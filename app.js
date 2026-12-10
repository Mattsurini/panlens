(() => {
  "use strict";

  const GEN = "https://gen.pollinations.ai/v1";
  const MAX_DIM = 1400;
  const JPEG_QUALITY = 0.82;

  const $ = (sel) => document.querySelector(sel);

  const el = {
    connect: document.getElementById("connect"),
    connectText: document.getElementById("connectText"),
    modePill: document.getElementById("modePill"),
    view: document.getElementById("view"),
    video: document.getElementById("video"),
    snapshot: document.getElementById("snapshot"),
    placeholder: document.getElementById("placeholder"),
    startCam: document.getElementById("startCam"),
    captureBtn: document.getElementById("captureBtn"),
    flipBtn: document.getElementById("flipBtn"),
    fileInput: document.getElementById("fileInput"),
    status: document.getElementById("status"),
    result: document.getElementById("result"),
    resultTitle: document.getElementById("result-title"),
    chips: document.getElementById("chips"),
    confidence: document.getElementById("confidence"),
    receiptMeta: document.getElementById("receiptMeta"),
    ingredients: document.getElementById("ingredients"),
    steps: document.getElementById("steps"),
    tip: document.getElementById("tip"),
    speakRecipe: document.getElementById("speakRecipe"),
    stopSpeak: document.getElementById("stopSpeak"),
    retake: document.getElementById("retake"),
    askForm: document.getElementById("askForm"),
    askInput: document.getElementById("askInput"),
    askBtn: document.getElementById("askBtn"),
    answer: document.getElementById("answer"),
  };

  let apiKey = null;
  let stream = null;
  let facing = "environment";
  let busy = false;
  let lastResult = null;
  let lastAnswer = "";
  let audioEl = null;
  let audioUrl = null;
  let speakActive = false;
  let wakePlayback = null;
  let playbackWatchdog = null;

  setStatus("");

  function setStatus(msg, kind = "") {
    el.status.textContent = msg;
    el.status.className = "status" + (kind ? " " + kind : "");
  }

  function captureEnabled() {
    return !busy;
  }

  function setBusy(on) {
    busy = on;
    el.captureBtn.disabled = !captureEnabled();
    el.askBtn.disabled = on;
    el.speakRecipe.disabled = on;
    if (on) setStatus("กำลังประมวลผล…", "loading");
  }

  function friendlyError(err) {
    const msg = String((err && err.message) || err);
    if (/401|UNAUTHORIZED|invalid (api )?key/i.test(msg)) {
      return "การเชื่อมต่อหมดอายุหรือไม่ถูกต้อง ให้เชื่อมต่อใหม่";
    }
    if (/429|rate limit|too many/i.test(msg)) return "คำขอเยอะไปชั่วคร้า ลองใหม่ในไม่ช้า";
    if (/timeout|abort|ตัด|เวลานาน/i.test(msg)) return "การเชื่อมต่อใช้เวลานานเกินไป ลองใหม่";
    if (/402|credit|balance|insufficient/i.test(msg)) return "ยอด Pollen ไม่พอใช้งาน";
    if (/FAILED_REQUEST|error/i.test(msg)) return "โมเดลไม่ตอบกลับ ลองถ่ายใหม่หรือถามอีกครั้ง";
    return "เกิดข้อผิดพลาด: " + (msg.slice(0, 180) || "ไม่ทราบสาเหตุ");
  }

  async function chat(messages, { maxTokens = 2200, json = true } = {}) {
    const body = {
      model: "openai/gpt-5.4-nano",
      messages,
      max_tokens: maxTokens,
    };
    if (json) body.response_format = { type: "json_object" };
    const res = await fetch(`${GEN}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 400)}`);
    const data = JSON.parse(text);
    const content = data?.choices?.[0]?.message?.content;
    if (!content) throw new Error("ไม่ได้รับผลลัพธ์จากโมเดล");
    return content;
  }

  function cleanJson(raw) {
    let s = String(raw).trim();
    s = s.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
    try {
      return JSON.parse(s);
    } catch {
      // Some models emit a trailing newline or prose after the object.
      const start = s.indexOf("{");
      const end = s.lastIndexOf("}");
      if (start !== -1 && end > start) return JSON.parse(s.slice(start, end + 1));
      throw new Error("ผลลัพธ์ไม่ใช่ JSON ที่ถูกต้อง");
    }
  }

  function normalizeRecipe(obj) {
    const recipe = obj?.recipe ?? obj;
    if (!recipe || !Array.isArray(recipe.steps) || !recipe.steps.length) {
      throw new Error("ผลลัพธ์ไม่มีขั้นตอนการทำ");
    }
    const steps = recipe.steps
      .map((s) => (typeof s === "string" ? s : s?.text))
      .filter((t) => typeof t === "string" && t.trim())
      .map((t) => t.trim());
    if (!steps.length) throw new Error("ผลลัพธ์ไม่มีขั้นตอนการทำ");

    return {
      seen: Array.isArray(obj.seen)
        ? obj.seen.filter((s) => typeof s === "string" && s.trim()).slice(0, 8)
        : [],
      dish: typeof obj.dish === "string" ? obj.dish : "",
      confidence: typeof obj.confidence === "string" ? obj.confidence : "",
      recipe: {
        title: String(recipe.title || "เมนูจากภาพ").slice(0, 160),
        time: String(recipe.time || "").slice(0, 60),
        servings: String(recipe.servings || "").slice(0, 60),
        ingredients: Array.isArray(recipe.ingredients)
          ? recipe.ingredients
              .map((ing) => (typeof ing === "string" ? { item: ing, note: "" } : ing))
              .filter((ing) => ing && typeof ing.item === "string" && ing.item.trim())
              .slice(0, 20)
          : [],
        steps: steps.slice(0, 8),
        tip: typeof recipe.tip === "string" ? recipe.tip.trim() : "",
      },
    };
  }

  function renderResult(data) {
    const r = data.recipe;
    el.resultTitle.textContent = r.title || data.dish || "เมนูจากภาพ";

    el.chips.replaceChildren(
      ...data.seen.map((s) => {
        const chip = document.createElement("span");
        chip.className = "chip";
        chip.textContent = s;
        return chip;
      })
    );
    if (!data.seen.length) el.chips.hidden = false;

    const bits = [];
    if (r.time) bits.push(r.time);
    if (r.servings) bits.push(r.servings);
    if (data.confidence) bits.push(`ความมั่นใจ: ${data.confidence}`);
    el.receiptMeta.textContent = bits.join(" · ") || "PanLens";

    const high = /สูง|high|medium/i.test(data.confidence) && !/ต่ำ|low/i.test(data.confidence);
    el.confidence.textContent = high ? "READY" : "CHECK";

    el.ingredients.replaceChildren(
      ...r.ingredients.map((ing) => {
        const li = document.createElement("li");
        const label = document.createElement("label");
        const box = document.createElement("input");
        box.type = "checkbox";
        const span = document.createElement("span");
        span.textContent = ing.item;
        if (ing.note) {
          const note = document.createElement("span");
          note.className = "note";
          note.textContent = ing.note;
          span.append(note);
        }
        label.append(box, span);
        li.append(label);
        return li;
      })
    );

    el.steps.replaceChildren(
      ...r.steps.map((text) => {
        const li = document.createElement("li");
        li.textContent = text;
        return li;
      })
    );

    el.tip.textContent = r.tip || "";
    el.tip.hidden = !r.tip;

    el.answer.replaceChildren();
    el.result.hidden = false;
    el.result.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function analyze(imageDataUrl) {
    if (!apiKey) {
      setStatus("ต้องเชื่อม Pollinations ก่อน กดป้ายเชื่อมด้านบน", "error");
      el.connect?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (busy) return;

    setBusy(true);
    setStatus("กำลังอ่านภาพ…", "loading");
    el.answer.replaceChildren();

    const system =
      "คือเชฟและผู้เชี่ยวชาญด้านอาหาร ถ่ายภาพให้ตรวจว่าเห็นอะไร เสนอเมนูที่ทำได้ด้วยวัตถุดิบในภาพ " +
      "และให้สั้นแต่ทำตามได้จริง ถ้าไม่แน่ใจให้บอกว่าค่อนข้างไม่แน่ใจใน confidence " +
      "ตอบเป็น JSON เท่านั้น ตามโครงสร้างที่กำหนด ห้ามข้อความอื่น";

    const userContent = [
      { type: "text", text: "วิเคราะห์ภาพนี้และสร้างสูตรทำอาหาร" },
      { type: "image_url", image_url: { url: imageDataUrl } },
    ];

    const schema =
      '{"seen":["รายการวัตถุดิบหรือสิ่งที่เห็น"],"dish":"ชื่อแนวเมนู","confidence":"สูง|กลาง|ต่ำ","recipe":{"title":"ชื่อเมนู","time":"เช่น 25 นาที","servings":"เช่น 2 ที่","ingredients":[{"item":"ชื่อวัตถุดิบ","note":"ปริมาณหรือหมายเหตุ"}],"steps":["ขั้นที่ 1","ขั้นที่ 2"],"tip":"คำแนะนำสั้น"}}';

    try {
      let raw = await chat([
        { role: "system", content: `${system}\nโครงสร้างที่ต้องใช้: ${schema}` },
        { role: "user", content: userContent },
      ], { maxTokens: 2600 });

      let data;
      try {
        data = normalizeRecipe(cleanJson(raw));
      } catch {
        setStatus("โมเดลตอบผิดรูปแบบ กำลังลองอีกครั้ง…", "loading");
        raw = await chat([
          { role: "system", content: "ตอบเป็น JSON ที่ถูกต้องเท่านั้น ตามโครงสร้างที่กำหนด ห้ามมีข้อความอื่น" },
          { role: "user", content: userContent },
        ], { maxTokens: 2600 });
        data = normalizeRecipe(cleanJson(raw));
      }
      lastResult = data;
      renderResult(data);
      setStatus("เตรียมพร้อมแล้ว · ฟังวิธีทำหรือถามต่อได้");
    } catch (err) {
      setStatus(friendlyError(err), "error");
    } finally {
      setBusy(false);
    }
  }

  const SILENT_WAV = "data:audio/wav;base64,UklGRmQBAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YUABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==";

  function unlockAudio() {
    if (audioEl) return;
    try {
      audioEl = new Audio(SILENT_WAV);
      audioEl.style.display = "none";
      document.body.appendChild(audioEl);
      audioEl.muted = true;
      audioEl.play().catch(() => {});
    } catch (e) {}
  }

  function stopSpeaking() {
    speakActive = false;
    if (playbackWatchdog) {
      clearTimeout(playbackWatchdog);
      playbackWatchdog = null;
    }
    if (wakePlayback) {
      const wake = wakePlayback;
      wakePlayback = null;
      wake();
    }
    if (audioEl) {
      audioEl.pause();
      audioEl.src = "";
      audioEl.remove();
      audioEl = null;
    }
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
      audioUrl = null;
    }
    el.stopSpeak.hidden = true;
    el.speakRecipe.hidden = false;
    el.speakRecipe.innerHTML = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 10v4h4l5 4V6L8 10H4Z" fill="currentColor"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg> ฟังวิธีทำ';
  }

  async function speak(text) {
    if (!apiKey) {
      setStatus("ต้องเชื่อม Pollinations ก่อนฟังเสียง", "error");
      return;
    }
    stopSpeaking();
    unlockAudio();
    speakActive = true;
    const chunks = splitChunks(text, 150);
    setBusy(true);
    try {
      for (let i = 0; i < chunks.length; i++) {
        if (!speakActive) return;
        setStatus(`กำลังสร้างเสียง ${i + 1}/${chunks.length}…`, "loading");
        const body = JSON.stringify({
          model: "openai/tts-1",
          input: chunks[i],
          voice: "alloy",
          format: "mp3",
        });
        const opts = {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body,
        };
        if (typeof AbortSignal.timeout === "function") opts.signal = AbortSignal.timeout(90000);
        const res = await fetch(`${GEN}/audio/speech`, opts);
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
        const blob = await res.blob();
        if (!speakActive) return;
        audioUrl = URL.createObjectURL(blob);
        if (!audioEl) {
          audioEl = new Audio(audioUrl);
          audioEl.style.display = "none";
          document.body.appendChild(audioEl);
          await audioEl.play();
        } else {
          audioEl.src = audioUrl;
          audioEl.muted = false;
          await audioEl.play();
        }
        if (!speakActive) return;
        el.speakRecipe.hidden = true;
        el.stopSpeak.hidden = false;
        setStatus(`กำลังฟัง… (${i + 1}/${chunks.length})`);
        playbackWatchdog = setTimeout(() => {
          stopSpeaking();
          setBusy(false);
          setStatus("เสียงตัดบอด ลองกดฟังอีกครั้ง", "error");
        }, 90000);
        await new Promise((resolve) => {
          if (audioEl.ended) {
            playbackWatchdog = null;
            return resolve();
          }
          wakePlayback = resolve;
          audioEl.onended = () => {
            playbackWatchdog = null;
            resolve();
          };
          audioEl.onerror = () => {
            playbackWatchdog = null;
            resolve();
          };
        });
        wakePlayback = null;
        if (!speakActive) return;
        URL.revokeObjectURL(audioUrl);
        audioUrl = null;
        audioEl = null;
      }
      setStatus("เล่นเสียงจบแล้ว");
    } catch (err) {
      stopSpeaking();
      setBusy(false);
      setStatus(friendlyError(err), "error");
      return;
    }
    stopSpeaking();
    setBusy(false);
  }

  function splitChunks(text, max) {
    const sentences = String(text).split(/(?<=[.?!])\s+/);
    const out = [];
    let cur = "";
    for (const part of sentences) {
      if ((cur + " " + part).trim().length > max && cur) {
        out.push(cur.trim());
        cur = part;
      } else {
        cur = cur ? `${cur} ${part}` : part;
      }
    }
    if (cur.trim()) out.push(cur.trim());
    const hard = [];
    for (const chunk of out) {
      for (let i = 0; i < chunk.length; i += max) hard.push(chunk.slice(i, i + max));
    }
    return hard.length ? hard : [String(text)];
  }

  function narration(data) {
    const r = data.recipe;
    const parts = [r.title];
    r.steps.forEach((step, i) => parts.push(`ขั้นที่ ${i + 1} ${step}`));
    return parts.join(". ") + ".";
  }

  function appendInline(parent, text) {
    String(text)
      .split(/(\*\*.+?\*\*|\*[^\n]+?\*)/g)
      .forEach((part) => {
        if (!part) return;
        if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
          const strong = document.createElement("strong");
          strong.textContent = part.slice(2, -2);
          parent.append(strong);
        } else if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
          const em = document.createElement("em");
          em.textContent = part.slice(1, -1);
          parent.append(em);
        } else {
          parent.append(document.createTextNode(part));
        }
      });
  }

  function renderAnswer(text) {
    lastAnswer = text;
    el.answer.replaceChildren();
    const head = document.createElement("div");
    head.className = "answer-head";
    const label = document.createElement("span");
    label.textContent = "คำตอบ";
    const speakBtn = document.createElement("button");
    speakBtn.type = "button";
    speakBtn.className = "btn ghost small";
    speakBtn.textContent = "ฟังคำตอบ";
    speakBtn.addEventListener("click", () => speak(lastAnswer));
    head.append(label, speakBtn);

    const body = document.createElement("div");
    const lines = String(text).replace(/(?<!\*)\*(?!\*)/g, "").split("\n");
    let list = [];
    const flushList = () => {
      if (!list.length) return;
      const ul = document.createElement("ul");
      ul.style.margin = "0 0 0.7em";
      ul.style.paddingLeft = "1.1em";
      list.forEach((l) => {
        const li = document.createElement("li");
        appendInline(li, l.replace(/^[-*•]\s+/, ""));
        ul.append(li);
      });
      body.append(ul);
      list = [];
    };
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) {
        flushList();
        continue;
      }
      if (/^[-*•]\s+/.test(line)) {
        list.push(line);
      } else {
        flushList();
        const p = document.createElement("p");
        appendInline(p, line);
        body.append(p);
      }
    }
    flushList();

    el.answer.append(head, body);
    el.answer.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async function ask(question) {
    if (!lastResult) return;
    if (!apiKey) {
      setStatus("ต้องเชื่อม Pollinations ก่อนถามต่อ", "error");
      return;
    }
    setBusy(true);
    setStatus("กำลังคิด…", "loading");
    const system =
      "คือผู้ช่วยทำอาหารที่เข้าใจบริบทจากเมนูที่เพิ่งให้ Respond เป็นภาษาไทยสั้น ๆ ใช้งานได้จริง " +
      "ถ้าไม่แน่ใจให้บอก ถามกลับได้ ห้ามให้คำแนะนำทางการแพทย์";
    const context = JSON.stringify(lastResult);
    try {
      const ans = await chat([
        { role: "system", content: `${system}\nเมนูบริบท (JSON): ${context}` },
        { role: "user", content: question },
      ], { maxTokens: 700, json: false });
      renderAnswer(ans);
      setStatus("ตอบแล้ว · ฟังคำตอบได้");
    } catch (err) {
      setStatus(friendlyError(err), "error");
    } finally {
      setBusy(false);
    }
  }

  function frameToJpeg() {
    const v = el.video;
    const w = v.videoWidth || 1280;
    const h = v.videoHeight || 960;
    const scale = Math.min(1, MAX_DIM / Math.max(w, h));
    const cw = Math.round(w * scale);
    const ch = Math.round(h * scale);
    const canvas = document.createElement("canvas");
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(v, 0, 0, cw, ch);
    return canvas.toDataURL("image/jpeg", JPEG_QUALITY);
  }

  function showSnapshot(dataUrl) {
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }
    el.video.srcObject = null;
    el.snapshot.src = dataUrl;
    el.snapshot.hidden = false;
    el.placeholder.hidden = true;
    el.view.classList.remove("live");
    el.view.classList.add("has-photo");
    el.captureBtn.disabled = false;
    el.flipBtn.hidden = false;
  }

  function resetToCamera() {
    lastResult = null;
    lastImage = null;
    el.result.hidden = true;
    el.answer.replaceChildren();
    el.snapshot.hidden = true;
    el.snapshot.removeAttribute("src");
    el.view.classList.remove("has-photo");
    el.view.classList.add("live");
    el.captureBtn.disabled = false;
    setStatus("");
    if (el.video.srcObject) {
      el.video.play().catch(() => {});
    } else {
      startCamera();
    }
  }

  async function startCamera() {
    if (stream) return stream;
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus("เบราว์เซอร์นี้ไม่สนับสนุนกล้อง ให้ใช้ปุ่มอัปโหลดภาพ", "error");
      return null;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false,
      });
      el.video.srcObject = stream;
      await el.video.play().catch(() => {});
      el.view.classList.add("live");
      el.placeholder.hidden = true;
      el.flipBtn.hidden = false;
      el.captureBtn.disabled = false;
      setStatus("กล้องเปิดแล้ว · จัดอาหารให้อยู่กลางกรอบ");
      return stream;
    } catch (err) {
      stream = null;
      setStatus(
        "เปิดกล้องไม่สำเร็จ (ต้องให้สิทธิ์กล้องหรือเปิดบน HTTPS) ให้ใช้ปุ่มอัปโหลดภาพแทน",
        "error"
      );
      return null;
    }
  }

  function handleFile(file) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setStatus("เลือกไฟล์รูปภาพได้", "error");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setStatus("ไฟล์ใหญ่เกิน 15 MB", "error");
      return;
    }
    setStatus("กำลังเตรียมภาพ…", "loading");
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, MAX_DIM / Math.max(img.width, img.height));
        const cw = Math.round(img.width * scale);
        const ch = Math.round(img.height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = cw;
        canvas.height = ch;
        canvas.getContext("2d").drawImage(img, 0, 0, cw, ch);
        const dataUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
        URL.revokeObjectURL(url);
        showSnapshot(dataUrl);
        analyze(dataUrl);
      } catch (err) {
        URL.revokeObjectURL(url);
        setBusy(false);
        setStatus(friendlyError(err), "error");
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setBusy(false);
      setStatus("อ่านไฟล์ภาพไม่สำเร็จ ลองใช้ไฟล์ JPEG หรือ PNG", "error");
    };
    img.src = url;
  }

  async function capture() {
    if (busy) return;
    if (!stream && el.view.classList.contains("has-photo")) {
      el.snapshot.hidden = true;
      el.snapshot.removeAttribute("src");
      el.view.classList.remove("has-photo");
    }
    if (!stream) {
      const s = await startCamera();
      if (!s) return;
      await new Promise((resolve) => {
        if (el.video.readyState >= 2) resolve();
        else el.video.addEventListener("loadeddata", resolve, { once: true });
      });
    }
    if (el.video.readyState < 2) {
      setStatus("กล้องยังเตรียมไม่เสร็จ ลองอีกครั้ง", "error");
      return;
    }
    const dataUrl = frameToJpeg();
    showSnapshot(dataUrl);
    analyze(dataUrl);
  }

  async function flip() {
    facing = facing === "environment" ? "user" : "environment";
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }
    el.snapshot.hidden = true;
    el.snapshot.removeAttribute("src");
    el.view.classList.remove("has-photo");
    await startCamera();
  }

  // Connect widget
  if (el.connect) {
    el.connect.addEventListener("change", () => {
      apiKey = el.connect.apiKey || null;
      if (apiKey) {
        el.connectText.textContent = "เชื่อมต่อแล้ว · ค่าใช้จ่ายมาจากยอด Pollen ของคุณ";
        el.modePill.textContent = "พร้อม";
        setStatus("เชื่อมต่อสำเร็จ ถ่ายภาพเพื่อเริ่ม");
      } else {
        el.connectText.textContent = "เชื่อมบัญชี Pollinations เพื่อใช้ยอด Pollen ของคุณ";
        el.modePill.textContent = "กล้อง";
        setStatus("ยังไม่เชื่อมต่อ — กดป้ายเชื่อมเพื่อใช้ยอด Pollen ของคุณ");
      }
    });
    if (el.connect.apiKey) {
      apiKey = el.connect.apiKey;
      el.connectText.textContent = "เชื่อมต่อแล้ว · ค่าใช้จ่ายมาจากยอด Pollen ของคุณ";
      el.modePill.textContent = "พร้อม";
    }
  }

  // Events
  el.captureBtn.addEventListener("click", capture);
  el.startCam.addEventListener("click", startCamera);
  el.flipBtn.addEventListener("click", flip);
  el.fileInput.addEventListener("change", (e) => {
    handleFile(e.target.files?.[0]);
    e.target.value = "";
  });
  el.retake.addEventListener("click", resetToCamera);
  el.speakRecipe.addEventListener("click", () => {
    if (lastResult) speak(narration(lastResult));
  });
  el.stopSpeak.addEventListener("click", () => {
    stopSpeaking();
    setBusy(false);
    setStatus("หยุดการเล่นเสียง");
  });
  el.askForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = el.askInput.value.trim();
    if (!q) return;
    if (busy) return;
    el.askInput.value = "";
    ask(q);
  });
  el.askInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      el.askForm.requestSubmit();
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && audioEl) audioEl.pause();
  });
})();
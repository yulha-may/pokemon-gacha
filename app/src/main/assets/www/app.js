(() => {
  "use strict";

  const SHINY_RATE = 0.01; // 이로치 확률 1%
  // 메가진화 / 거다이맥스 확률 각 1% (그 모습이 있는 포켓몬만)
  const FORM_RATE = 0.01;
  const FORM_LABEL = { mega: "메가진화", gmax: "거다이맥스" };
  const MAX_LOG = 5000;
  const GEN_REGION = ["", "관동", "성도", "호연", "신오", "하나", "칼로스", "알로라", "가라르", "팔데아"];
  const SPRITE = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/";
  // id 가 숫자면 공식 일러스트, "h:경로" 면 HOME 3D 그림, "d:경로" 면 도트 그림 (겉모습만 다른 폼)
  const artUrl = (id, shiny) => {
    const sh = shiny ? "shiny/" : "";
    if (typeof id !== "string") return `${SPRITE}other/official-artwork/${sh}${id}.png`;
    const [kind, path] = id.split(":");
    return kind === "h" ? `${SPRITE}other/home/${sh}${path}.png` : `${SPRITE}${sh}${path}.png`;
  };
  const iconUrl = (id, shiny) => `${SPRITE}${shiny ? "shiny/" : ""}${typeof id === "string" ? id.split(":")[1] : id}.png`;
  // 목록용 작은 그림: 드림월드 그림 → 없으면 HOME 3D → 도트 순서로 시도
  // 드림월드에는 이로치가 없어서 이로치는 HOME 이로치 그림을 씀
  const listIcons = (id, shiny) => {
    const path = typeof id === "string" ? id.split(":")[1] : id;
    const home = (sh) => `${SPRITE}other/home/${sh ? "shiny/" : ""}${path}.png`;
    return shiny
      ? [home(true), iconUrl(id, true), home(false)]
      : [`${SPRITE}other/dream-world/${path}.svg`, home(false), iconUrl(id, false)];
  };
  // <img> 태그용: 첫 그림 + 실패하면 다음 그림으로 넘어가는 속성
  const listImg = (id, shiny) => {
    const [first, ...rest] = listIcons(id, shiny);
    return `src="${first}" data-fb="${rest.join("|")}" onerror="nextIcon(this)"`;
  };
  window.nextIcon = (img) => {
    const rest = (img.dataset.fb || "").split("|").filter(Boolean);
    if (!rest.length) { img.onerror = null; return; }
    img.dataset.fb = rest.slice(1).join("|");
    img.classList.toggle("dot", !rest[0].includes("/other/")); // 도트 그림이면 각지게
    img.src = rest[0];
  };
  const isDot = (id) => typeof id === "string" && id.startsWith("d:");
  const SPARKLE = '<svg><use href="#i-sparkle"/></svg>';

  // [id, 이름, 세대, 성비, [타입], 영어이름] → 객체
  const ALL = window.POKEMON.map(([id, name, gen, genderRate, types, en]) => ({ id, name, gen, genderRate, types, en }));
  const BY_ID = new Map(ALL.map((p) => [p.id, p]));
  const TYPES = new Map(window.POKE_TYPES.map((t) => [t.id, t]));
  const GENS = [...new Set(ALL.map((p) => p.gen))].sort((a, b) => a - b);
  // 다른 모습: 도감번호 → [{ id(폼 이미지 ID), kind("mega"|"gmax"|"region"|"form"), name, types, female(암컷 전용) }]
  const FORMS = new Map(Object.entries(window.POKE_FORMS || {}).map(([sid, list]) =>
    [Number(sid), list.map(([id, kind, name, types, sex, group, img]) =>
      ({ id, kind, name, types, female: sex === "F", forceFemale: sex === "Fx", group: group || null, img: img || null }))]));
  const FORM_BY_ID = new Map([...FORMS.values()].flat().map((f) => [f.id, f]));
  const isSpecial = (kind) => kind === "mega" || kind === "gmax";

  const $ = (id) => document.getElementById(id);
  const store = {
    get(key, def) { try { return JSON.parse(localStorage.getItem(key)) ?? def; } catch { return def; } },
    set(key, val) { localStorage.setItem(key, JSON.stringify(val)); },
  };

  // 다크/라이트 모드 (index.html 에서 처음 값을 이미 적용함)
  function applyTheme(t) {
    document.documentElement.dataset.theme = t;
    document.querySelector('meta[name="theme-color"]').content = t === "light" ? "#eef1f8" : "#0d0f1a";
    $("themeBtn").setAttribute("aria-label", t === "light" ? "다크 모드로 전환" : "라이트 모드로 전환");
    try { window.AndroidApp?.setDarkTheme?.(t !== "light"); } catch {} // 상태바/내비게이션바 색 맞추기
  }
  applyTheme(document.documentElement.dataset.theme || "dark");
  $("themeBtn").addEventListener("click", () => {
    const t = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    store.set("theme", t);
    applyTheme(t);
  });

  // ---------- 상태 ----------
  let filter = Object.assign({ gens: [], types: [], and: false, noDup: false }, store.get("filter", {}));
  let draft = null; // 필터 시트에서 편집 중인 값 (적용 누르면 filter 로)
  let log = store.get("log", []); // { id, s(이로치), g("M"|"F"|"N"), t(시각) }
  let sortNew = store.get("sortNew", true);

  // ---------- 유틸 ----------
  const tcolor = (tid) => `var(--t-${TYPES.get(tid).key})`;
  const typeBadge = (tid, sm) => `<span class="type-badge${sm ? " sm" : ""}" style="--tc:${tcolor(tid)}">${TYPES.get(tid).name}</span>`;
  const genderHtml = (g) =>
    g === "M" ? '<span class="male">♂ 수컷</span>' : g === "F" ? '<span class="female">♀ 암컷</span>' : "무성";
  const genderShort = (g) => (g === "M" ? '<span class="male">♂</span>' : g === "F" ? '<span class="female">♀</span>' : "무성");
  const dexNo = (id) => "No." + String(id).padStart(4, "0");
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const rand = () => {
    if (window.crypto?.getRandomValues) {
      const a = new Uint32Array(1);
      crypto.getRandomValues(a);
      return a[0] / 4294967296;
    }
    return Math.random();
  };
  function toast(msg, ms = 2200) {
    document.querySelectorAll(".toast").forEach((t) => t.remove());
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), ms);
  }
  window.showToast = toast; // 네이티브에서도 호출

  // ---------- 필터 ----------
  // 뽑기 후보 목록: 리전폼·폼체인지는 기본 모습과 따로 한 칸씩 (예: 체리꼬 / 체리꼬 포지폼 = 2칸)
  //  - 코스프레 피카츄처럼 묶인 모습은 묶음 전체가 한 칸
  //  - 암컷 전용 모습(냐오닉스 암컷 등)은 따로 칸을 만들지 않고, 기본 칸에서 암컷이 나오면 그 모습
  const ENTRIES = ALL.flatMap((p) => {
    const list = [{ p, key: `s${p.id}`, types: p.types, vs: null }];
    const groups = new Map();
    for (const v of FORMS.get(p.id) || []) {
      if (isSpecial(v.kind) || v.female) continue;
      if (!v.group) { list.push({ p, key: `f${v.id}`, types: v.types, vs: [v] }); continue; }
      if (!groups.has(v.group)) {
        const g = { p, key: `g${p.id}${v.group}`, types: v.types, vs: [] };
        groups.set(v.group, g);
        list.push(g);
      }
      groups.get(v.group).vs.push(v);
    }
    return list;
  });

  // 기록 1건이 어느 칸에서 나왔는지 (중복 제외용)
  function keyOf(e) {
    if (e.v) return e.v;
    const f = FORM_BY_ID.get(e.f?.id); // 예전 기록 호환
    if (f && !isSpecial(f.kind) && !f.female) return f.group ? `g${e.id}${f.group}` : `f${f.id}`;
    return `s${e.id}`;
  }

  // f.noDup 이면 이미 잡은 칸은 제외
  function poolOf(f, ignoreNoDup = false) {
    const caught = f.noDup && !ignoreNoDup ? new Set(log.map(keyOf)) : null;
    return ENTRIES.filter((en) =>
      !caught?.has(en.key) && (!f.gens.length || f.gens.includes(en.p.gen)) && typeMatch(en.types, f));
  }
  function typeMatch(types, f) {
    if (!f.types.length) return true;
    return f.and ? f.types.every((t) => types.includes(t)) : types.some((t) => f.types.includes(t));
  }

  // 뽑힌 칸의 모습 정하기
  function pickVariant(en, gender) {
    if (en.vs) return en.vs[Math.floor(rand() * en.vs.length)];
    if (gender === "F") return (FORMS.get(en.p.id) || []).find((v) => v.female) || null;
    return null;
  }
  const pool = () => poolOf(filter);

  function renderSummary() {
    const n = pool().length;
    const gens = filter.gens.length ? filter.gens.map((g) => g + "세대").join(", ") : "전 세대";
    const types = filter.types.length
      ? " · " + filter.types.map((t) => TYPES.get(t).name).join(filter.and ? "+" : "/")
      : " · 모든 타입";
    const dup = filter.noDup ? " · 중복 제외" : "";
    let text;
    if (n) text = `${esc(gens + types + dup)} · <b>${filter.noDup ? "남은 " : ""}${n}마리</b>`;
    else if (filter.noDup && poolOf(filter, true).length) text = "이 조건의 포켓몬을 모두 모았어요! 🎉 · <b>필터 변경</b>";
    else text = "조건에 맞는 포켓몬이 없어요 · <b>필터 변경</b>";
    $("filterText").innerHTML = text;
    $("rollBtn").disabled = n === 0 || rolling;
    $("filterSummary").classList.toggle("active", !!(filter.gens.length || filter.types.length || filter.noDup));
  }

  function renderSheet() {
    $("genChips").innerHTML = GENS.map(
      (g) => `<button class="tile ${draft.gens.includes(g) ? "on" : ""}" data-gen="${g}"><b>${g}세대</b><small>${GEN_REGION[g] || ""}</small></button>`
    ).join("");
    $("typeChips").innerHTML = [...TYPES.values()]
      .map((t) => `<button class="tile type ${draft.types.includes(t.id) ? "on" : ""}" style="--tc:${tcolor(t.id)}" data-type="${t.id}"><b>${t.name}</b></button>`)
      .join("");
    $("typeAnd").checked = draft.and;
    $("noDup").checked = !!draft.noDup;
    const n = poolOf(draft).length;
    const all = poolOf(draft, true).length;
    $("noDupSub").textContent = `이미 잡은 포켓몬은 다시 나오지 않아요 (이 조건에서 ${all - poolOf({ ...draft, noDup: true }).length}/${all}마리 잡음)`;
    $("applyFilter").textContent = n
      ? `${draft.noDup ? "남은 " : "후보 "}${n}마리 · 적용`
      : draft.noDup && all ? "이 조건의 포켓몬을 모두 모았어요" : "조건에 맞는 포켓몬이 없어요";
    $("applyFilter").disabled = n === 0;
  }

  function toggleIn(arr, v) {
    const i = arr.indexOf(v);
    i < 0 ? arr.push(v) : arr.splice(i, 1);
    arr.sort((a, b) => a - b);
  }

  function openSheet(open) {
    if (open) {
      draft = JSON.parse(JSON.stringify(filter));
      renderSheet();
    }
    $("sheet").classList.toggle("open", open);
    $("sheet").setAttribute("aria-hidden", String(!open));
    $("sheetScrim").hidden = !open;
  }

  $("genChips").addEventListener("click", (e) => {
    const b = e.target.closest("[data-gen]");
    if (b) { toggleIn(draft.gens, Number(b.dataset.gen)); renderSheet(); }
  });
  $("typeChips").addEventListener("click", (e) => {
    const b = e.target.closest("[data-type]");
    if (b) { toggleIn(draft.types, Number(b.dataset.type)); renderSheet(); }
  });
  $("typeAnd").addEventListener("change", (e) => { draft.and = e.target.checked; renderSheet(); });
  $("noDup").addEventListener("change", (e) => { draft.noDup = e.target.checked; renderSheet(); });
  $("resetFilter").addEventListener("click", () => { draft = { gens: [], types: [], and: false, noDup: false }; renderSheet(); });
  $("applyFilter").addEventListener("click", () => {
    filter = draft;
    store.set("filter", filter);
    renderSummary();
    openSheet(false);
  });
  $("filterSummary").addEventListener("click", () => openSheet(true));
  $("sheetScrim").addEventListener("click", () => openSheet(false));

  // ---------- 뽑기 ----------
  const rollGender = (rate) => (rate < 0 ? "N" : rand() < rate / 8 ? "F" : "M");
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const loadImg = (src) => new Promise((res) => {
    const img = new Image();
    img.onload = img.onerror = () => res();
    img.src = src;
    setTimeout(res, 2500); // 느린 네트워크에서도 너무 오래 기다리지 않음
  });

  // 메가진화/거다이맥스 판정 (각 1%, 둘 다 걸리면 그중 하나)
  function rollForm(p, gender) {
    const forms = FORMS.get(p.id) || [];
    const hits = [];
    for (const kind of ["mega", "gmax"]) {
      if (forms.some((f) => f.kind === kind) && rand() < FORM_RATE) hits.push(kind);
    }
    if (!hits.length) return null;
    const kind = hits[Math.floor(rand() * hits.length)];
    let list = forms.filter((f) => f.kind === kind);
    // 메가냐오닉스처럼 성별로 모습이 갈리면 뽑힌 성별에 맞춤
    const mark = gender === "M" ? "♂" : gender === "F" ? "♀" : null;
    if (mark && list.some((f) => f.name.endsWith(mark))) list = list.filter((f) => f.name.endsWith(mark));
    return { k: kind, id: list[Math.floor(rand() * list.length)].id };
  }

  // 기록 1건 → 화면에 보일 이름/이미지/타입
  // (예전 버전의 테라스탈 기록처럼 모르는 폼은 기본 모습으로 보여줌)
  function viewOf(e) {
    const p = BY_ID.get(e.id);
    const f = e.f?.id ? FORM_BY_ID.get(e.f.id) : null;
    return {
      p,
      kind: f && isSpecial(f.kind) ? f.kind : null, // 메가진화/거다이맥스만 특수 연출
      img: f ? f.img || f.id : p.id,
      name: f ? f.name : p.name,
      types: f ? f.types : p.types,
    };
  }

  // 이미지가 없을 때 대체 이미지로 (이로치 일러스트 → 이로치 도트 → 일반 일러스트)
  function setArt(img, id, shiny) {
    img.classList.toggle("dot", isDot(id)); // 도트 그림은 크게 키울 때 각지게
    const urls = shiny ? [artUrl(id, true), iconUrl(id, true), artUrl(id, false)] : [artUrl(id, false), iconUrl(id, false)];
    let i = 0;
    img.onerror = () => { if (++i < urls.length) img.src = urls[i]; else img.onerror = null; };
    img.src = urls[0];
  }

  let rolling = false;
  async function roll() {
    const candidates = pool();
    if (!candidates.length || rolling) return;
    rolling = true;

    const en = candidates[Math.floor(rand() * candidates.length)];
    const p = en.p;
    const entry = { id: p.id, v: en.key, s: rand() < SHINY_RATE, g: rollGender(p.genderRate), t: Date.now() };
    const variant = pickVariant(en, entry.g);
    if (variant) entry.f = { k: variant.kind, id: variant.id };
    if (variant?.forceFemale) entry.g = "F"; // 코스프레 피카츄는 항상 암컷
    // 메가진화/거다이맥스는 기본 모습 칸에서만 (걸리면 그 모습으로)
    const form = en.vs ? null : rollForm(p, entry.g);
    if (form) entry.f = form;
    log.push(entry);
    if (log.length > MAX_LOG) log = log.slice(-MAX_LOG);
    store.set("log", log);

    const card = $("card");
    card.classList.remove("empty", "shiny", "mega", "gmax");
    card.classList.add("rolling");
    $("formBadge").hidden = true;
    $("formFx").innerHTML = "";
    $("art").hidden = true;
    $("sparkles").innerHTML = "";
    $("rollBtn").disabled = true;
    $("rollBtn").classList.add("busy");
    // 연출 중에는 이전 결과 정보를 가림
    $("name").textContent = "· · ·";
    $("dex").textContent = "???";
    $("shinyBadge").hidden = true;
    $("types").innerHTML = "";
    ["gen", "gender", "shiny"].forEach((k) => ($(k).textContent = "—"));
    $("dexBg").textContent = "";

    await Promise.all([wait(1250), loadImg(artUrl(viewOf(entry).img, entry.s))]);

    card.classList.remove("rolling");
    const flash = $("flash");
    flash.classList.remove("go");
    void flash.offsetWidth;
    flash.classList.add("go");
    showResult(p, entry);

    rolling = false;
    $("rollBtn").classList.remove("busy");
    renderSummary();
    if (filter.noDup && !pool().length && !entry.s && !isSpecial(entry.f?.k)) setTimeout(() => toast("🎉 이 조건의 포켓몬을 모두 모았어요!", 3000), 700);
    if ($("drawer").classList.contains("open")) renderLog();
  }

  function setColors(c1, c2) {
    document.documentElement.style.setProperty("--c1", c1);
    document.documentElement.style.setProperty("--c2", c2 ?? c1);
  }

  function showResult(p, e) {
    const v = viewOf(e);
    const card = $("card");
    const art = $("art");
    const tc = (t) => tcolor(t);
    if (v.kind === "gmax") setColors("#ff2d6f", tc(v.types[0]));
    else setColors(tc(v.types[0]), tc(v.types[1] ?? v.types[0]));
    card.classList.toggle("shiny", e.s);
    ["mega", "gmax"].forEach((k) => card.classList.toggle(k, v.kind === k));
    setArt(art, v.img, e.s);
    art.alt = v.name;
    art.hidden = false;
    art.classList.remove("pop");
    void art.offsetWidth;
    art.classList.add("pop");

    $("dexBg").textContent = "#" + String(p.id).padStart(4, "0");
    $("dex").textContent = dexNo(p.id);
    $("shinyBadge").hidden = !e.s;
    $("name").textContent = v.name;
    $("types").innerHTML = v.types.map((t) => typeBadge(t)).join("");
    $("gen").textContent = `${p.gen}세대`;
    $("gender").innerHTML = genderHtml(e.g);
    $("shiny").innerHTML = e.s ? '<span class="gold">이로치</span>' : "일반";

    // 특수 폼 배지 + 효과
    const fb = $("formBadge");
    fb.hidden = !v.kind;
    fb.className = "form-badge " + (v.kind || "");
    if (v.kind === "mega") {
      fb.innerHTML = `<svg><use href="#i-mega"/></svg>메가진화`;
      $("formFx").innerHTML = '<i class="ring"></i>';
    } else if (v.kind === "gmax") {
      fb.innerHTML = `<svg><use href="#i-gmax"/></svg>거다이맥스`;
      $("formFx").innerHTML = '<i class="cloud c1"></i><i class="cloud c2"></i><i class="cloud c3"></i>';
    }

    if (e.s) {
      // 반짝이 뿌리기
      $("sparkles").innerHTML = Array.from({ length: 9 }, (_, i) => {
        const x = 8 + rand() * 84, y = 6 + rand() * 80, d = (i * 0.18).toFixed(2), s = 10 + rand() * 14;
        return `<i style="left:${x}%;top:${y}%;width:${s}px;height:${s}px;animation-delay:${d}s">${SPARKLE}</i>`;
      }).join("");
    }
    const msgs = [];
    if (v.kind) msgs.push(v.kind === "mega" ? "🧬 메가진화!" : "🌪️ 거다이맥스!");
    if (e.s) msgs.push("✨ 이로치 등장! ✨");
    if (msgs.length) {
      toast(msgs.join("\n"), 2800);
      navigator.vibrate?.(v.kind && e.s ? [80, 60, 80, 60, 200] : [60, 60, 120]);
    }
  }

  $("rollBtn").addEventListener("click", roll);

  // ---------- 가챠 로그 ----------
  function fmtTime(t) {
    const d = new Date(t);
    const pad = (n) => String(n).padStart(2, "0");
    return `${pad(d.getMonth() + 1)}.${pad(d.getDate())}<br>${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  const LOG_PAGE = 200;
  let logShown = LOG_PAGE;

  function renderLog() {
    const list = sortNew ? [...log].reverse() : log;
    $("statTotal").textContent = log.length.toLocaleString();
    $("statShiny").textContent = log.reduce((n, e) => n + (e.s ? 1 : 0), 0).toLocaleString();
    $("statForm").textContent = log.reduce((n, e) => n + (isSpecial(FORM_BY_ID.get(e.f?.id)?.kind) ? 1 : 0), 0).toLocaleString();
    $("statUnique").textContent = new Set(log.map((e) => e.id)).size.toLocaleString();
    document.querySelectorAll("[data-sort]").forEach((b) => b.classList.toggle("on", (b.dataset.sort === "new") === sortNew));
    document.querySelector(".seg").classList.toggle("old", !sortNew);

    if (!list.length) {
      $("logList").innerHTML = '<li class="log-empty">아직 뽑은 포켓몬이 없어요</li>';
      return;
    }
    const rows = list.slice(0, logShown).map((e) => {
      const p = BY_ID.get(e.id);
      if (!p) return "";
      const v = viewOf(e);
      const fb = v.kind
        ? `<span class="form-badge sm ${v.kind}">${FORM_LABEL[v.kind]}</span>`
        : "";
      return `<li class="item ${e.s ? "shiny" : ""} ${v.kind ? "special" : ""}" style="--tc:${tcolor(v.types[0])}">
        <div class="log-icon"><img loading="lazy" ${listImg(v.img, e.s)} alt=""></div>
        <div class="log-main">
          <div class="log-name">${esc(v.name)}${e.s ? SPARKLE : ""}</div>
          <div class="log-sub">${dexNo(p.id)} · ${p.gen}세대 · ${genderShort(e.g)}</div>
          <div class="log-sub">${v.types.map((t) => typeBadge(t, true)).join("")}${fb}</div>
        </div>
        <div class="log-time">${fmtTime(e.t)}</div>
      </li>`;
    });
    if (list.length > logShown) rows.push(`<li><button class="log-more" id="moreLog">더 보기 (${list.length - logShown}개 남음)</button></li>`);
    $("logList").innerHTML = rows.join("");
    $("moreLog")?.addEventListener("click", () => { logShown += LOG_PAGE; renderLog(); });
  }

  document.querySelectorAll("[data-sort]").forEach((b) =>
    b.addEventListener("click", () => {
      sortNew = b.dataset.sort === "new";
      store.set("sortNew", sortNew);
      logShown = LOG_PAGE;
      renderLog();
      $("logList").scrollTop = 0;
    })
  );

  $("clearLog").addEventListener("click", () => {
    if (!log.length) return;
    if (!confirm(`가챠 기록 ${log.length}개를 모두 삭제할까요?`)) return;
    log = [];
    store.set("log", log);
    renderLog();
    renderSummary(); // 중복 제외 중이면 후보 수가 바뀜
  });

  function openDrawer(open) {
    $("drawer").classList.toggle("open", open);
    $("drawer").setAttribute("aria-hidden", String(!open));
    $("scrim").hidden = !open;
    if (open) { logShown = LOG_PAGE; renderLog(); }
  }
  $("menuBtn").addEventListener("click", () => openDrawer(true));
  $("closeDrawer").addEventListener("click", () => openDrawer(false));
  $("scrim").addEventListener("click", () => openDrawer(false));
  // 안드로이드 뒤로가기: 열린 시트/사이드바부터 닫음 (네이티브에서 호출, 처리했으면 true)
  window.handleBack = () => {
    if ($("detail").classList.contains("open")) { closeDetail(); return true; }
    if ($("sheet").classList.contains("open")) { openSheet(false); return true; }
    if ($("drawer").classList.contains("open")) { openDrawer(false); return true; }
    if ($("dexView").classList.contains("open")) { openDex(false); return true; }
    return false;
  };

  // ---------- 도감 ----------
  let dexGen = 0; // 0 = 전체
  let dexCaughtOnly = store.get("dexCaughtOnly", false);

  function dexStats() {
    const m = new Map(); // id → { n, shiny, first, M, F, N }
    for (const e of log) {
      let r = m.get(e.id);
      if (!r) m.set(e.id, (r = { n: 0, shiny: 0, first: e.t, M: 0, F: 0, N: 0, mega: 0, gmax: 0, region: 0, form: 0, formIds: new Set() }));
      r.n++;
      const fm = e.f?.id && FORM_BY_ID.get(e.f.id);
      if (fm) { r[fm.kind]++; r.formIds.add(fm.id); }
      if (!fm || fm.female) r.base = true;
      if (e.s) r.shiny++;
      r[e.g] = (r[e.g] || 0) + 1;
      if (e.t < r.first) r.first = e.t;
    }
    return m;
  }

  function renderDex() {
    const st = dexStats();
    const inGen = dexGen ? ALL.filter((p) => p.gen === dexGen) : ALL;
    const caught = inGen.filter((p) => st.has(p.id)).length;
    const shinyKinds = inGen.filter((p) => st.get(p.id)?.shiny).length;
    $("dexCount").textContent = caught;
    $("dexTotal").textContent = inGen.length + "마리";
    const pct = inGen.length ? (caught / inGen.length) * 100 : 0;
    $("dexPct").textContent = (pct > 0 && pct < 1 ? pct.toFixed(1) : Math.floor(pct)) + "%";
    $("dexBar").style.width = pct + "%";
    $("dexSub").innerHTML = `${dexGen ? `${dexGen}세대 ${GEN_REGION[dexGen]}` : "전국"} 도감 · <span class="gold">✨ 이로치 ${shinyKinds}종</span>`;

    $("dexTabs").innerHTML = [0, ...GENS].map((g) => {
      const list = g ? ALL.filter((p) => p.gen === g) : ALL;
      const c = list.filter((p) => st.has(p.id)).length;
      return `<button class="gen-tab ${g === dexGen ? "on" : ""}" data-dexgen="${g}">${g ? g + "세대" : "전체"}<small>${c}/${list.length}</small></button>`;
    }).join("");

    $("dexCaughtOnly").checked = dexCaughtOnly;
    const shown = dexCaughtOnly ? inGen.filter((p) => st.has(p.id)) : inGen;
    $("dexGrid").innerHTML = shown.length
      ? shown.map((p) => {
          const r = st.get(p.id);
          return `<button class="dex-cell ${r ? "caught" : ""} ${r?.shiny ? "shiny" : ""}" style="--tc:${tcolor(p.types[0])}" data-dexid="${p.id}">
            ${r?.shiny ? `<span class="star">${SPARKLE}</span>` : ""}
            ${r && r.n > 1 ? `<span class="cnt">×${r.n}</span>` : ""}
            <img loading="lazy" ${listImg(p.id, false)} alt="">
            ${(FORMS.get(p.id) || []).filter((f) => !f.female).length ? `<span class="more">+${(FORMS.get(p.id) || []).filter((f) => !f.female).length}</span>` : ""}
            <span class="no">${String(p.id).padStart(4, "0")}</span>
            <span class="nm">${r ? esc(p.name) : "???"}</span>
          </button>`;
        }).join("")
      : '<div class="dex-empty">아직 잡은 포켓몬이 없어요.<br>뽑기를 해보세요!</div>';
  }

  function openDex(open) {
    if (open) { renderDex(); $("dexGrid").scrollTop = 0; }
    $("dexView").classList.toggle("open", open);
    $("dexView").setAttribute("aria-hidden", String(!open));
  }

  function openDetail(id) {
    const p = BY_ID.get(id);
    const r = dexStats().get(id);
    if (!p || !r) return;
    let showShiny = r.shiny > 0 && r.shiny === r.n; // 이로치만 잡았으면 이로치부터
    const d = new Date(r.first);
    const pad = (n) => String(n).padStart(2, "0");
    const genders = p.genderRate < 0 ? `무성 ${r.N}` : `<span class="male">♂ ${r.M}</span><span class="bar"></span><span class="female">♀ ${r.F}</span>`;
    const allForms = (FORMS.get(p.id) || []).filter((f) => !f.female);
    const tiles = [{ id: 0, name: "기본", img: p.id, got: !!r.base },
      ...[...allForms].sort((a, b) => isSpecial(a.kind) - isSpecial(b.kind)).map((f) => ({ id: f.id, kind: f.kind, name: f.name.replace(p.name, "").trim().replace(/^메가([XYZ])$/, "메가 $1") || f.name, img: f.img || f.id, got: r.formIds.has(f.id) }))];
    let formId = r.base ? 0 : (tiles.find((t) => t.got) || tiles[0]).id; // 잡은 모습부터 보여주기
    const got = (r.base ? 1 : 0) + allForms.filter((f) => r.formIds.has(f.id)).length;
    $("detail").style.setProperty("--tc", tcolor(p.types[0]));
    $("detail").innerHTML = `
      <div class="d-top">
        <img id="dImg" alt="">
        <div class="d-switch">
          <button data-shiny="0" class="${showShiny ? "" : "on"}">일반</button>
          <button data-shiny="1" class="${showShiny ? "on" : ""}" ${r.shiny ? "" : "disabled"}>✨ 이로치</button>
        </div>
        <button class="glass-btn small d-close" id="dClose" aria-label="닫기"><svg><use href="#i-close"/></svg></button>
      </div>
      <div class="d-body">
        <span class="dex">${dexNo(p.id)} · ${p.gen}세대 ${GEN_REGION[p.gen]}</span>
        <div class="d-name"><span id="dName"></span><span class="d-en">${esc(p.en)}</span></div>
        <div class="types" id="dTypes"></div>
        ${allForms.length ? `<div class="d-label">모습 <b>${got}/${allForms.length + 1}</b></div>
        <div class="d-tiles">
          ${tiles.map((t) => `<button data-form="${t.id}" class="${t.kind || ""} ${t.got ? "got" : "lock"} ${t.id === formId ? "on" : ""}">
            <img alt=""><i>${t.got ? "✓" : "🔒"}</i><span>${esc(t.name)}</span></button>`).join("")}
        </div>` : ""}
        <div class="stats">
          <div class="stat"><span class="k">만난 횟수</span><span class="v">${r.n}회</span></div>
          <div class="stat"><span class="k">이로치</span><span class="v ${r.shiny ? "gold" : ""}">${r.shiny}회</span></div>
          <div class="stat"><span class="k">성별 기록</span><span class="v g">${genders}</span></div>
        </div>
        <div class="d-first">처음 만난 날 · ${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}</div>
      </div>`;
    const draw = () => {
      setArt($("dImg"), formId ? FORM_BY_ID.get(formId).img || formId : p.id, showShiny);
      $("dImg").classList.toggle("locked", formId ? !r.formIds.has(formId) : !r.base);
      $("dName").textContent = formId ? FORM_BY_ID.get(formId).name : p.name; // 고른 모습의 이름
      fitName();
      const types = formId ? FORM_BY_ID.get(formId).types : p.types; // 고른 모습의 타입
      $("dTypes").innerHTML = types.map((t) => typeBadge(t)).join("");
      $("detail").style.setProperty("--tc", tcolor(types[0]));
      $("detail").querySelectorAll(".d-tiles button").forEach((b, i) => setArt(b.querySelector("img"), tiles[i].img, showShiny));
    };
    function fitName() { // 긴 이름은 한 줄에 들어가게 글자 크기를 줄임
      const el = $("detail").querySelector(".d-name");
      let size = 28;
      el.style.fontSize = size + "px";
      while (el.scrollWidth > el.clientWidth && size > 17) el.style.fontSize = --size + "px";
    }
    draw();
    $("detail").querySelectorAll("[data-shiny]").forEach((b) =>
      b.addEventListener("click", () => {
        showShiny = b.dataset.shiny === "1";
        draw();
        $("detail").querySelectorAll("[data-shiny]").forEach((x) => x.classList.toggle("on", x === b));
      })
    );
    $("detail").querySelectorAll("[data-form]").forEach((b) =>
      b.addEventListener("click", () => {
        formId = Number(b.dataset.form);
        draw();
        $("detail").querySelectorAll("[data-form]").forEach((x) => x.classList.toggle("on", x === b));
      })
    );
    $("dClose").addEventListener("click", closeDetail);
    $("detail").classList.add("open");
    $("detail").setAttribute("aria-hidden", "false");
    $("detailScrim").hidden = false;
  }
  function closeDetail() {
    $("detail").classList.remove("open");
    $("detail").setAttribute("aria-hidden", "true");
    $("detailScrim").hidden = true;
  }

  $("dexBtn").addEventListener("click", () => openDex(true));
  $("dexClose").addEventListener("click", () => openDex(false));
  $("detailScrim").addEventListener("click", closeDetail);
  $("statUnique").parentElement.addEventListener("click", () => { openDrawer(false); openDex(true); });
  $("dexTabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-dexgen]");
    if (!b) return;
    dexGen = Number(b.dataset.dexgen);
    renderDex();
    $("dexGrid").scrollTop = 0;
  });
  $("dexCaughtOnly").addEventListener("change", (e) => {
    dexCaughtOnly = e.target.checked;
    store.set("dexCaughtOnly", dexCaughtOnly);
    renderDex();
  });
  $("dexGrid").addEventListener("click", (e) => {
    const b = e.target.closest("[data-dexid]");
    if (!b) return;
    if (b.classList.contains("caught")) openDetail(Number(b.dataset.dexid));
    else toast("아직 만나지 못한 포켓몬이에요");
  });

  // ---------- 버전 / 업데이트 ----------
  const native = window.AndroidApp;
  $("version").textContent = native ? `v${native.getVersion()} · 업데이트 확인` : "웹 미리보기";
  $("updateBtn").addEventListener("click", () => {
    if (native) native.checkUpdate();
    else toast("업데이트 확인은 앱에서만 가능해요.");
  });

  renderSummary();
  renderLog();
})();

// PokeAPI 공개 CSV 데이터로 앱에 내장할 포켓몬 데이터(data.js)를 생성합니다.
// 사용법: node scripts/build-data.mjs
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const BASE = "https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/";
const KO = "3", EN = "9";

async function csv(name) {
  const res = await fetch(BASE + name + ".csv");
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  const [head, ...rows] = (await res.text()).trim().split(/\r?\n/);
  const keys = head.split(",");
  // 필요한 CSV에는 따옴표 안 쉼표가 들어간 필드가 없지만, 혹시 몰라 간단히 처리
  return rows.map((line) => {
    const cells = [];
    let cur = "", q = false;
    for (const ch of line) {
      if (ch === '"') q = !q;
      else if (ch === "," && !q) { cells.push(cur); cur = ""; }
      else cur += ch;
    }
    cells.push(cur);
    return Object.fromEntries(keys.map((k, i) => [k, cells[i] ?? ""]));
  });
}

const [species, names, ptypes, types, typeNames, pokemon, forms, formNames] = await Promise.all(
  [
    "pokemon_species", "pokemon_species_names", "pokemon_types", "types", "type_names",
    "pokemon", "pokemon_forms", "pokemon_form_names",
  ].map(csv)
);

const ko = new Map(), en = new Map();
for (const n of names) {
  if (n.local_language_id === KO) ko.set(n.pokemon_species_id, n.name);
  if (n.local_language_id === EN) en.set(n.pokemon_species_id, n.name);
}

const typeKo = new Map(typeNames.filter((t) => t.local_language_id === KO).map((t) => [t.type_id, t.name]));
const TYPE_IDS = types.filter((t) => Number(t.id) <= 18).map((t) => t.id); // 18개 본편 타입만
const typeList = TYPE_IDS.map((id) => ({
  id: Number(id),
  key: types.find((t) => t.id === id).identifier,
  name: typeKo.get(id),
}));

const typesOf = new Map();
for (const pt of ptypes) {
  if (!typesOf.has(pt.pokemon_id)) typesOf.set(pt.pokemon_id, []);
  typesOf.get(pt.pokemon_id)[Number(pt.slot) - 1] = Number(pt.type_id);
}

const list = species
  .map((s) => [
    Number(s.id),
    ko.get(s.id) || en.get(s.id) || s.identifier,
    Number(s.generation_id),
    Number(s.gender_rate), // -1: 무성, 0~8: 암컷일 확률(8분의 n)
    (typesOf.get(s.id) || []).filter(Boolean),
    en.get(s.id) || s.identifier,
  ])
  .sort((a, b) => a[0] - b[0]);

const missing = list.filter((p) => !p[4].length);
if (missing.length) throw new Error("타입 없는 포켓몬: " + missing.map((p) => p[0]).join(","));

// ---------- 특수 폼: 메가진화 / 거다이맥스 ----------
// { 도감번호: [[폼 pokemon_id, "mega"|"gmax", 한국어 이름, [타입ID...]], ...] }
const speciesOf = new Map(pokemon.map((p) => [p.id, p.species_id]));
const speciesIdent = new Map(species.map((s) => [s.id, s.identifier]));
const formKo = new Map(formNames.filter((n) => n.local_language_id === KO).map((n) => [n.pokemon_form_id, n.form_name]));
const SUFFIX = { x: "X", y: "Y", z: "Z", male: "♂", female: "♀" };
const special = {};
let megaN = 0, gmaxN = 0;
for (const f of forms) {
  const kind = f.is_mega === "1" ? "mega" : f.form_identifier === "gmax" || f.form_identifier.endsWith("-gmax") ? "gmax" : null;
  if (!kind) continue;
  const sid = speciesOf.get(f.pokemon_id);
  const base = ko.get(sid);
  let name = formKo.get(f.id);
  if (!name || !name.includes(base)) {
    // 한국어 폼 이름이 없으면 만들어 줌: 메가리자몽X, 거다이맥스 리자몽
    const rest = f.identifier.replace(speciesIdent.get(sid), "").split("-").filter((w) => w && w !== "mega" && w !== "gmax");
    const suf = rest.map((w) => SUFFIX[w] || "").join("");
    name = kind === "mega" ? `메가${base}${suf}` : `거다이맥스 ${base}`;
  }
  const t = (typesOf.get(f.pokemon_id) || []).filter(Boolean);
  (special[sid] ||= []).push([Number(f.pokemon_id), kind, name, t]);
  kind === "mega" ? megaN++ : gmaxN++;
}

// ---------- 리전폼 / 폼체인지 ----------
// 별도 능력치/타입을 가진 폼(pokemon 항목이 따로 있는 것)만 넣음.
// 색만 다르거나 종류가 너무 많은 폼, 그림이 없는 폼은 제외.
const EXCLUDE = [
  /^pikachu-(?!(rock-star|belle|pop-star|phd|libre|cosplay)$)/, /^minior-/, /totem/, /^koraidon-/, /^miraidon-/, /^pumpkaboo-/, /^gourgeist-/,
  /^squawkabilly-/, /^eevee-starter$/, /^greninja-battle-bond$/,
  /power-construct$/, /^rockruff-own-tempo$/,
];
const REGION = { alola: "알로라", galar: "가라르", hisui: "히스이", paldea: "팔데아" };
// 데이터에 한국어 폼 이름이 없는 것들
const FORM_KO = {
  "dialga-origin": "오리진폼", "palkia-origin": "오리진폼", "basculin-white-striped": "백색근의 모습",
  "basculegion-female": "암컷의 모습", "enamorus-therian": "영물폼", "oinkologne-female": "암컷의 모습",
  "palafin-hero": "마이티폼", "tatsugiri-droopy": "늘어진 모습", "tatsugiri-stretchy": "뻗은 모습",
  "gimmighoul-roaming": "도보폼", "terapagos-terastal": "테라스탈폼", "terapagos-stellar": "스텔라폼",
  "tauros-paldea-combat-breed": "컴뱃종", "tauros-paldea-blaze-breed": "블레이즈종", "tauros-paldea-aqua-breed": "워터종",
  "darmanitan-galar-zen": "달마모드",
  "cherrim-sunshine": "포지폼", "xerneas-active": "액티브모드", "pichu-spiky-eared": "삐쭉귀",
  "sinistea-antique": "진품", "polteageist-antique": "진품",
  "maushold-family-of-three": "세 식구", "dudunsparce-three-segment": "세 마디",
  "pikachu-rock-star": "하드록 피카츄", "pikachu-belle": "마담 피카츄", "pikachu-pop-star": "아이돌 피카츄",
  "pikachu-phd": "닥터 피카츄", "pikachu-libre": "마스크드 피카츄", "pikachu-cosplay": "코스프레 피카츄",
};
// 여러 모습을 한 묶음으로 취급 (묶음이 뽑힐 확률 = 다른 모습 하나와 같음, 묶음 안에서 다시 랜덤)
const GROUP = { cosplay: /^pikachu-(rock-star|belle|pop-star|phd|libre|cosplay)$/, trim: /^furfrou-(?!natural$)/ };
// 이 모습이면 항상 암컷 (코스프레 피카츄)
const FORCE_FEMALE = /^pikachu-(rock-star|belle|pop-star|phd|libre|cosplay)$/;
let regionN = 0, formN = 0;
// 겉모습만 다른 폼 중 넣을 것: 공식 일러스트가 없어서 HOME 3D 그림(h:) 또는 도트 그림(d:) 사용
const COSMETIC = {
  "burmy-sandy": "h:412-sandy", "burmy-trash": "h:412-trash", "cherrim-sunshine": "h:421-sunshine",
  "shellos-east": "h:422-east", "gastrodon-east": "h:423-east", "xerneas-active": "h:716-active",
  "frillish-female": "h:female/592", "jellicent-female": "h:female/593", "pyroar-female": "h:female/668",
  "pichu-spiky-eared": "d:172-spiky-eared", "sinistea-antique": "d:854-antique", "polteageist-antique": "d:855-antique",
  "poltchageist-artisan": "d:1012-artisan", "sinistcha-masterpiece": "d:1013-masterpiece",
  // 트리미앙 컷 9가지 (한 묶음: 트리미앙 컷이 뽑히면 9가지 중 하나)
  ...Object.fromEntries(["heart", "star", "diamond", "debutante", "matron", "dandy", "la-reine", "kabuki", "pharaoh"]
    .map((c) => [`furfrou-${c}`, `h:676-${c}`])),
};
const pokeById = new Map(pokemon.map((p) => [p.id, p]));
for (const f of forms) {
  const pk = pokeById.get(f.pokemon_id);
  if (!pk || f.is_mega === "1" || f.form_identifier.includes("gmax")) continue;
  const img = COSMETIC[f.identifier];
  if (pk.is_default === "1" && !img) continue;
  if (EXCLUDE.some((re) => re.test(f.identifier))) continue;
  const sid = pk.species_id;
  const base = ko.get(sid);
  const words = f.form_identifier.split("-");
  const region = words.map((w) => REGION[w]).find(Boolean);
  let label = FORM_KO[f.identifier] || formKo.get(f.id) || "";
  if (/의 모습$/.test(label) && region && label.startsWith(region)) label = ""; // "알로라의 모습" 은 이름에 이미 들어감
  let name;
  if (region) name = `${region} ${base}` + (label ? ` (${label})` : "");
  else if (label.includes(base)) name = label; // 히트로토무, 블랙큐레무 등
  else name = `${base} (${label || f.form_identifier})`;
  const t = (typesOf.get(f.pokemon_id) || []).filter(Boolean);
  // 겉모습 폼은 pokemon_id 가 기본 모습과 같아서 폼 ID(+100000)를 고유 번호로 씀
  const row = [img ? 100000 + Number(f.id) : Number(f.pokemon_id), region ? "region" : "form", name, t];
  // 5번째: "F" 암컷일 때만 나오는 모습 / "Fx" 이 모습이면 항상 암컷,  6번째: 묶음 이름
  const group = Object.keys(GROUP).find((g) => GROUP[g].test(f.identifier));
  const sex = words.includes("female") ? "F" : FORCE_FEMALE.test(f.identifier) ? "Fx" : group ? "" : null;
  if (sex !== null || img) row.push(sex || "");
  if (group || img) row.push(group || "");
  if (img) row.push(img); // 7번째: 그림 경로

  (special[sid] ||= []).push(row);
  region ? regionN++ : formN++;
}

const out = join(dirname(fileURLToPath(import.meta.url)), "../app/src/main/assets/www/data.js");
writeFileSync(
  out,
  "// 자동 생성 파일 - scripts/build-data.mjs 로 다시 만드세요. 출처: PokeAPI (https://pokeapi.co)\n" +
    "// 포켓몬 형식: [도감번호, 한국어 이름, 세대, 성비(-1 무성 / 0~8 암컷 n/8), [타입ID...], 영어 이름]\n" +
    "window.POKE_TYPES = " + JSON.stringify(typeList) + ";\n" +
    "window.POKEMON = [\n" + list.map((p) => JSON.stringify(p)).join(",\n") + "\n];\n" +
    "// 특수 폼: { 도감번호: [[폼ID, \"mega\"|\"gmax\"|\"region\"|\"form\", 한국어 이름, [타입ID...], (\"F\" 암컷 전용 / \"Fx\" 항상 암컷), (묶음), (그림: \"h:\" HOME 3D / \"d:\" 도트)], ...] }\n" +
    "window.POKE_FORMS = {\n" + Object.entries(special).map(([k, v]) => `${k}:${JSON.stringify(v)}`).join(",\n") + "\n};\n"
);
console.log(`포켓몬 ${list.length}마리, 타입 ${typeList.length}개, 메가진화 ${megaN}개, 거다이맥스 ${gmaxN}개, 리전폼 ${regionN}개, 폼체인지 ${formN}개 → ${out}`);

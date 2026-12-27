/* entities.js — who is who in a piece of text. A canon-aware name resolver over the library's
   2,134 characters (src/index/search.json): every full name, nickname and epithet from the ASOIAF
   index, a hand-curated clue layer for the great houses (keywords, kin and default readings taken
   from the books), and a scoring pass that reads the surrounding prose to decide between people
   who share a name — "Jon" belongs to one of twenty-two characters, "the Imp" to one.

   Three consumers: the Fanfictions X-Ray (writer.js → views/story.js, views/story-plan.js),
   the immersive reader's X-Ray links (views/reader.js) and the story-bible "canon page" lookup.
   Pure logic, no views, no chrome, no network beyond the index file the rest of the app already
   loads. Nothing here is sent anywhere. */
import { searchIndex } from "./core.js";

/* ---------- fixed vocabularies ---------- */

/** Titles of the Known World that are never a name of their own. */
const HONORIFICS = new Set(("the a an ser lord lady king queen prince princess maester archmaester grand septon septa khal khaleesi magister commander captain master father mother brother sister uncle aunt").split(" "));
/** Words that carry no weight as clues. */
const STOP = new Set(("the and for that with from his her was were are had has have not but you they their this into who one all out about after before when of in to by at on as it he she them we us our your my me i its him them then than said says could would should will can did does do been being am is").split(" "));
/** Extras only useful when reading heraldry and epithets. */
const CLUE_SKIP = new Set("house knight knights order clan family guard sworn son daughter wife widow lord lady girl boy man men woman women young old".split(" "));
/** Bastard surnames double as everyday words ("Snow fell"), so never match them alone. */
const BASTARD = new Set(["snow", "stone", "sand", "waters", "rivers", "hill", "pyke", "flowers", "storm"]);
/** Place names that occasionally turn up as an alias ("Taena of Myr" → "Myr"); they name a place, not a person. */
const PLACE_WORDS = new Set("myr braavos lys pentos tyrosh qohor norvos volantis lorath asshai westeros essos sothoryos dorne westerlands riverlands stormlands crownlands winterfell riverrun casterly highgarden dragonstone sunspear eyrie oldtown lannisport gulltown whiteharbor".split(" "));
/** Ordinary English words that happen to be names or epithets — never matched from a first name,
    a bare alias or a single-word full name (sentence-initial "Mercy" is not a character). */
const COMMON = new Set(("will stone stones flowers hill hills river rivers water waters snow sand started storm storms grace day days green black iron bull mercy justice temperance pate pink may rose roses summer winter autumn spring ghost lady ladies dog dogs spider imp hound mountain stranger warrior smith maiden crone sweet little old young great big long short high low white red gold grey gray blue brown yellow silver copper steel bronze star stars moon sun dawn dusk night light dark fire flames ice blood bone bones crow crows raven ravens wolf wolves lion stag dragon hawk falcon kraken spear spears sword swords shield crown crowns throne hand hands eye eyes face heart hearts love war peace honour honor death dead life true false good kind bold brave wise strong swift silent hungry merry jolly happy sad angry proud humble holy wicked cruel gentle bitter sour salt honey flower garden field forest sea ocean sky wind rain road gate wall bridge castle keep tower hall house man men woman women boy girl child son daughter wife husband widow knight squire guard steward captain master fool friend enemy brother sister uncle aunt king queen prince princess realm north south east west morning evening year month hour time grave oath promise duty faith hope fear joy pain wrath pride grief shame glory victory defeat feast ale wine bread easy ben").split(" "));

const WORD = /[\p{L}\p{M}\p{N}\u200C\u200D]+/gu;
const NAME_OK = /^[\p{L}\p{M}\p{N}\s'’.-]+$/u;

const LOCAL_WINDOW = 48;        // tokens either side of a contested name
const MIN_CONFIDENCE = 2.0;     // lowest score that may resolve a shared name
const MIN_MARGIN_RATIO = 1.15;  // the winner must beat the runner-up by this much
const MAX_RELATION_BONUS = 6.0; // ceiling on kin + learned co-occurrence help
const MAX_CHAPTER_BONUS = 1.5;  // ceiling on the chapter-wide clue tie-breaker
const SCALE = 4;                // keeps clue weights on the same scale as the original thresholds
const DEFAULT_EDGE = 1.25;      // a name's default reading wins near-ties ("Jon" → Jon Snow)

/* ---------- curated clue layer ----------
   id~clues~related ids~default readings  (ids are search.json character ids)
   Keywords and kin come from the books as they stand when Robert reaches Winterfell; a default is
   the reading used only when the surrounding prose cannot tell two namesakes apart. */
const CURATED = `
339~Lord of Winterfell, Warden of the North, Ice, honour~232 901~Ned
232~born Tully of Riverrun, wife of Eddard, Lady of Winterfell, godswood, sept~339~
1880~heir to Winterfell, eldest son, Grey Wind, direwolf~583 1022~
957~eldest daughter, songs, needlework, Lady, direwolf~148~
148~younger daughter, needlework, Nymeria, direwolf, Needle~957 583~
208~son of Eddard, seven, climbing, towers, direwolf~1880 891~Bran, Brandon
891~youngest son, three, Shaggydog, direwolf~208~
583~bastard of Winterfell, Ghost, direwolf, Night's Watch, crow, Castle Black~1880 148~Jon
181~First Ranger, Night's Watch, black, Wall~583~Benjen
1022~ward of Winterfell, Iron Islands, bow, Balon's son~1880~Theon
1649~chain, ravens, Winterfell, maester~~
912~master-at-arms, whiskers, yard, knight~Rodrik
595~captain of the guard, Winterfell~339~
1069~steward of Winterfell~Vayon
557~steward's daughter, friend of Sansa~957~Jeyne
20~septa, needlework, Sansa, Arya~Mordane
1749~stories, Others, knitting, Winterfell, Old Nan~Nan
2~stableboy, simple, giant~Hodor
1650~sister of Eddard, dead, crypts, Rhaegar, winter roses~339 901~Lyanna
887~father of Eddard, dead, burned by Aerys~Rickard
901~King on the Iron Throne, warhammer, wine, hunting, Lyanna, Usurper~339 238~Robert
238~queen, wife of Robert, golden hair, green eyes~529~Cersei
565~crown prince, heir to the Iron Throne~238 955~Joffrey
775~princess, daughter of Cersei~Myrcella
1029~young prince, second son of Cersei~Tommen
529~Kingsguard, golden armour, twin of Cersei, Kingslayer~238 1052~Jaime
1052~dwarf, books, wine, mismatched eyes, Imp~529~Tyrion
27~Lord of Casterly Rock, Warden of the West, gold~Tywin
605~brother of Tywin~27~Kevan
955~burned face, Joffrey's sworn shield, Hound~565~Sandor
1442~huge, brutal knight, Tywin's bannerman, Mountain~27~Gregor
1963~Lord of Dragonstone, master of ships, stern~1319~Stannis
1935~wife of Stannis, born Florent~1963~Selyse
975~daughter of Stannis, greyscale~1963~
1319~smuggler, Dragonstone, shortened fingers, Onion Knight~1963~Davos
743~red priestess, Asshai, R'hllor, fires~1963~Melisandre
862~Lord of Storm's End, master of laws~640~Renly
572~Hand of the King, Lord of the Eyrie, dead, foster father~688 901~
688~widow of Jon Arryn, the Eyrie, sister of Catelyn~232~Lysa
894~sickly boy, Eyrie, son of Lysa~688~
823~master of coin, mockingbird, Littlefinger~2069~Petyr
2069~eunuch, master of whisperers, little birds, Spider~823~
1826~old maester, long beard, small council~Pycelle
168~Lord Commander of the Kingsguard, Bold~Barristan
752~Kingsguard~Meryn
202~Kingsguard~Boros
701~Kingsguard~Mandon
521~King's Justice, mute, headsman~Ilyn
533~commander of the City Watch, gold cloaks~Janos
1418~armourer's apprentice, smith, bull helm~2013~
2013~armourer, Street of Steel~Tobho
503~Lord of Riverrun, ailing~346~Hoster
346~heir to Riverrun~503~Edmure
223~brother of Hoster, Knight of the Gate, Blackfish~688~Brynden
1093~Lord of the Crossing, the Twins, many sons~Walder
691~Lord of Highgarden, Warden of the South~Mace
784~mother of Mace, sharp tongue, Queen of Thorns~Olenna
640~tourney, roses, Highgarden, Knight of Flowers~862~Loras
16~maid of Highgarden~640~Margaery
850~Lord of Horn Hill, stern soldier~Randyll
954~eldest son of Randyll, bookish, fat, Night's Watch~583~Samwell, Sam
216~tall maid, sword, armour, Evenstar's daughter~Brienne
12~Lord of the Iron Islands, Pyke~Balon
150~daughter of Balon, longship~12~Asha
385~brother of Balon, exile, Silence~Euron
1074~Lord Captain of the Iron Fleet~Victarion
326~Prince of Dorne, gout, Sunspear~Doran
1770~brother of Doran, spear, poison, Red Viper~Oberyn
130~princess, daughter of Doran~326~Arianne
933~Lord of the Dreadfort, pale eyes, leeches~Roose
849~bastard of the Dreadfort~933~Ramsay
585~Lord of the Last Hearth, huge, loud, Greatjon~Greatjon
884~Lord of Karhold~Karstark
1124~Lord of White Harbor, fat~Wyman
506~crannogman, Greywater Watch~339~Howland
692~Lady of Bear Island~Maege
547~Lord Commander of the Night's Watch, raven, Old Bear~Jeor
54~blind old maester, Castle Black~547~Aemon
79~master-at-arms, Castle Black, bitter~Alliser
1132~recruiter, black brother~Yoren
832~ranger, Shadow Tower, Halfhand~Qhorin
1666~King-beyond-the-Wall, wildlings, deserter~Mance
1303~exile in Pentos, silver hair, violet eyes, dragon eggs, khaleesi~1079~Daenerys, Dany
1079~exile, crown, waking the dragon, Pentos~1303 1520~Viserys
62~dead king, wildfire, Mad King~Aerys
867~dead crown prince, harp, Trident~1650~Rhaegar
361~wife of Rhaegar, dead~867~Elia
1520~cheesemonger, Pentos, manse~1079~Illyrio
1346~Dothraki, khalasar, braid, khal~Drogo
1560~exile from Bear Island, knight in Essos~1303~Jorah
217~sellsword~Bronn
190~Lord of Blackhaven~Beric
2002~red priest, flaming sword~Thoros
`.trim().split("\n").map(line => {
  const p = line.split("~");
  const rel = p.length >= 4 ? p[2] : "", dflt = p.length >= 4 ? p[3] : (p[2] || "");
  return {
    id: Number(p[0]), clues: p[1] || "",
    related: String(rel).split(/\s+/).filter(Boolean).map(Number).filter(Number.isFinite),
    dflt: String(dflt).split(",").map(s => s.trim()).filter(Boolean),
  };
});

/* ---------- tiny helpers ---------- */
const fold = s => String(s == null ? "" : s).replace(/\s+/g, " ").trim().toLowerCase();

/* Default readings, id~names: used only when the prose cannot separate two namesakes ("Arya" of
   House Stark rather than Arya Flint or Arya Waynwood, "Jon" Snow rather than Jon Arryn). */
const DEFAULTS = `
339~Ned, Eddard, Eddard Stark
232~Catelyn, Catelyn Stark
1880~Robb, Robb Stark
957~Sansa, Sansa Stark
148~Arya, Arya Stark
208~Bran, Brandon, Brandon Stark
891~Rickon, Rickon Stark
583~Jon, Jon Snow
181~Benjen, Benjen Stark
1022~Theon, Theon Greyjoy
1650~Lyanna, Lyanna Stark
887~Rickard, Rickard Stark
901~Robert
238~Cersei, Cersei Lannister
565~Joffrey, Joffrey Baratheon
529~Jaime, Jaime Lannister
1052~Tyrion, Tyrion Lannister
27~Tywin, Tywin Lannister
955~Sandor, Sandor Clegane
1442~Gregor, Gregor Clegane
1963~Stannis, Stannis Baratheon
1319~Davos, Davos Seaworth
862~Renly, Renly Baratheon
572~Jon Arryn
688~Lysa, Lysa Arryn
894~Robert Arryn
823~Petyr, Petyr Baelish
168~Barristan, Barristan Selmy
1826~Pycelle, Grand Maester Pycelle
521~Ilyn, Ilyn Payne
533~Janos, Janos Slynt
2013~Tobho, Tobho Mott
503~Hoster, Hoster Tully
346~Edmure, Edmure Tully
223~Brynden, Brynden Tully
1093~Walder, Walder Frey
691~Mace, Mace Tyrell
784~Olenna
640~Loras, Loras Tyrell
16~Margaery, Margaery Tyrell
850~Randyll, Randyll Tarly
954~Samwell, Samwell Tarly, Sam
216~Brienne, Brienne of Tarth
12~Balon, Balon Greyjoy
150~Asha, Asha Greyjoy
385~Euron, Euron Greyjoy
1074~Victarion, Victarion Greyjoy
326~Doran, Doran Martell
1770~Oberyn, Oberyn Martell
130~Arianne, Arianne Martell
933~Roose, Roose Bolton
849~Ramsay
585~Jon Umber
884~Rickard Karstark
1124~Wyman, Wyman Manderly
506~Howland, Howland Reed
692~Maege, Maege Mormont
547~Jeor, Jeor Mormont
54~Aemon, Maester Aemon
79~Alliser, Alliser Thorne
832~Qhorin
1666~Mance, Mance Rayder
1303~Daenerys, Dany, Daenerys Targaryen
1079~Viserys, Viserys Targaryen
62~Aerys
867~Rhaegar, Rhaegar Targaryen
361~Elia, Elia Martell
1520~Illyrio, Illyrio Mopatis
1346~Drogo, Khal Drogo
1560~Jorah, Jorah Mormont
217~Bronn
190~Beric, Beric Dondarrion
2002~Thoros
1649~Luwin, Maester Luwin
912~Rodrik, Rodrik Cassel
595~Jory, Jory Cassel
557~Jeyne, Jeyne Poole
1069~Vayon, Vayon Poole
20~Mordane, Septa Mordane
1749~Nan, Old Nan
2~Hodor
`.trim().split("\n").map(line => {
  const [id, names] = line.split("~");
  return { id: Number(id), names: String(names || "").split(",").map(s => s.trim()).filter(Boolean) };
});
const pushMap = (m, k, v) => { const a = m.get(k); if (a) { if (!a.includes(v)) a.push(v); } else m.set(k, [v]); };
const okWord = t => !!t && t.length >= 3 && !COMMON.has(t) && !HONORIFICS.has(t) && !STOP.has(t);

/** Unicode-aware tokenizer: words, their offsets, paragraph numbers and capitalization. */
export function tokenize(src) {
  const s = String(src == null ? "" : src).normalize("NFC");
  const tokens = [], starts = [], ends = [], paras = [], cap = [];
  let para = 0, prevEnd = 0, possAt = -1, m;
  WORD.lastIndex = 0;
  while ((m = WORD.exec(s))) {
    const w = m[0], start = m.index;
    if (start === possAt && w.length === 1 && (w === "s" || w === "S")) { prevEnd = start + 1; continue; }
    if (tokens.length && /[\r\n]/.test(s.slice(prevEnd, start))) para++;
    prevEnd = start + w.length;
    const next = s.charAt(prevEnd);
    if (next === "'" || next === "\u2019") possAt = prevEnd + 1;
    const first = String.fromCodePoint(w.codePointAt(0));
    const upper = first !== first.toLowerCase() || first.toLowerCase() === first.toUpperCase();
    tokens.push(w.toLowerCase());
    starts.push(start); ends.push(prevEnd); paras.push(para); cap.push(upper ? 1 : 0);
  }
  return { tokens, starts, ends, paras, cap };
}
const simpleTokens = s => tokenize(s).tokens;
function stripHon(tokens) {
  let i = 0;
  while (i < tokens.length && HONORIFICS.has(tokens[i])) i++;
  return tokens.slice(i);
}

function cleanAliases(list, name) {
  const out = [], seen = new Set([fold(name)]);
  for (const raw of list || []) {
    const a = String(raw == null ? "" : raw).replace(/\s+/g, " ").trim();
    if (a.length < 3 || a.length > 60) continue;
    if (!NAME_OK.test(a) || /^['’"`]/.test(a)) continue;
    const k = a.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(a);
  }
  return out;
}

/* ---------- the roster ---------- */
let rosterP = null;

/** The compiled character roster (built once per page load, shared by every consumer). */
export function getRoster() {
  return (rosterP ||= buildRoster().catch(err => { rosterP = null; throw err; }));
}
/** Fire-and-forget warm-up so the first X-Ray scan does not wait on the index. */
export const warmEntities = () => getRoster().catch(() => null);

async function buildRoster() {
  const ix = await searchIndex();
  const raw = (ix && ix.chars) || [];
  for (const p of ix.places || []) for (const tok of simpleTokens(`${p.n || ""} ${p.r || ""}`)) PLACE_WORDS.add(tok);
  const chars = [], byId = new Map(), byName = new Map(), byAlias = new Map();
  for (const x of raw) {
    const name = String(x.n == null ? "" : x.n).replace(/\s+/g, " ").trim();
    const id = Number(x.i);
    if (!name || !Number.isFinite(id) || byId.has(id)) continue;
    const rec = {
      i: id, n: name, aka: cleanAliases(x.a, name), culture: x.c || "", g: x.g || "",
      houses: (x.h || []).map(String).filter(Boolean), clues: [], related: [], dflt: [], w: null,
    };
    byId.set(id, chars.length);
    chars.push(rec);
    pushMap(byName, name.toLowerCase(), id);
    for (const a of rec.aka) pushMap(byAlias, a.toLowerCase(), id);
  }
  for (const c of CURATED) {
    const idx = byId.get(c.id);
    if (idx === undefined) continue;
    const rec = chars[idx];
    if (c.clues) rec.clues.push(c.clues);
    for (const r of c.related) { const ri = byId.get(r); if (ri !== undefined && ri !== idx && !rec.related.includes(ri)) rec.related.push(ri); }
    for (const d of c.dflt) { const k = simpleTokens(d).join(" "); if (k && !rec.dflt.includes(k)) rec.dflt.push(k); }
  }
  for (const d of DEFAULTS) {
    const idx = byId.get(d.id);
    if (idx === undefined) continue;
    const rec = chars[idx];
    for (const name of d.names) { const k = simpleTokens(name).join(" "); if (k && !rec.dflt.includes(k)) rec.dflt.push(k); }
  }

  /* names: full names, aliases, honorific-stripped forms, then derived first names and surnames */
  const names = new Map();
  const addName = (toks, idx, kind) => {
    if (!toks.length || toks.length > 5) return;
    if (toks.length === 1 && (COMMON.has(toks[0]) || HONORIFICS.has(toks[0]) || PLACE_WORDS.has(toks[0]))) return;
    const key = toks.join(" ");
    let rec = names.get(key);
    if (!rec) { rec = { tokens: toks, all: new Set(), full: new Set(), explicit: new Set(), surnameOnly: true }; names.set(key, rec); }
    rec.all.add(idx);
    if (kind === "full") { rec.full.add(idx); rec.explicit.add(idx); rec.surnameOnly = false; }
    else if (kind === "alias") { rec.explicit.add(idx); rec.surnameOnly = false; }
    else if (kind === "first") rec.surnameOnly = false;
  };
  chars.forEach((c, idx) => {
    if (/['’]s(\s|$)/.test(c.n)) return;          // "Illyrio's first wife", "the Sailor's Wife" — not callable names
    const full = simpleTokens(c.n);
    const bare = stripHon(full);
    addName(full, idx, "full");
    if (bare.length && bare.length !== full.length) addName(bare, idx, "alias");
    for (const a of c.aka) addName(simpleTokens(a), idx, "alias");
    if (bare.length > 1) {
      if (okWord(bare[0])) addName([bare[0]], idx, "first");
      const rest = bare.slice(1);
      if (rest[0] !== "of" && !BASTARD.has(rest.join(" ")) && (rest.length > 1 || okWord(rest[0]))) addName(rest, idx, "surname");
    }
  });

  const index = new Map();
  for (const rec of names.values()) {
    // A full name outranks someone else's alias, first name or surname — but only for multi-word
    // names: the index has one-word pages ("Ned", "Walder", "Pate") that would otherwise swallow
    // the bare names of far better-known characters, so single-word names always stay open to
    // everyone who can claim them and are settled by context or a default reading.
    const owners = rec.tokens.length > 1 && rec.full.size ? [...rec.full] : [...rec.all];
    // a bare house surname ("Stark", "Lannister", "Frey") names a family, not a person
    if (!rec.explicit.size && rec.surnameOnly && owners.length > 2) continue;
    const kind = rec.full.size ? "full" : (rec.explicit.size ? "alias" : "derived");
    const bucket = index.get(rec.tokens[0]) || (index.set(rec.tokens[0], []), index.get(rec.tokens[0]));
    bucket.push({ tokens: rec.tokens, owners, explicit: rec.explicit.size > 0, kind });
  }
  for (const bucket of index.values()) {
    bucket.sort((a, b) => b.tokens.length - a.tokens.length || (b.explicit ? 1 : 0) - (a.explicit ? 1 : 0));
  }

  /* clue bags: surnames, epithets, curated keywords and house names — weighted by rarity */
  const N = chars.length;
  const df = new Map();
  const bags = new Array(N);
  chars.forEach((c, idx) => {
    const bag = new Map();
    const bare = stripHon(simpleTokens(c.n));
    const first = bare[0] || "";
    const add = (text, base) => {
      const seen = new Set();
      for (const tok of simpleTokens(text)) {
        if (tok.length < 3 || tok === first || STOP.has(tok) || HONORIFICS.has(tok) || CLUE_SKIP.has(tok) || BASTARD.has(tok)) continue;
        const f = seen.has(tok) ? 0.25 : 1;
        seen.add(tok);
        bag.set(tok, (bag.get(tok) || 0) + base * f);
      }
    };
    if (bare.length > 1) add(bare.slice(1).join(" "), 6);
    for (const a of c.aka) add(a, 4.5);
    if (c.clues.length) add(c.clues.join(" "), 1.5);
    if (c.houses.length) add(c.houses.join(" "), 1.2);
    bags[idx] = bag;
    for (const tok of bag.keys()) df.set(tok, (df.get(tok) || 0) + 1);
  });
  const norm = Math.log(1 + Math.max(1, N));
  const inv = new Map();
  chars.forEach((c, idx) => {
    const w = new Map();
    for (const [tok, base] of bags[idx]) {
      const d = df.get(tok) || 1;
      const wt = SCALE * base * (Math.log(1 + (N + 1) / (d + 0.5)) / norm);
      w.set(tok, wt);
      const post = inv.get(tok) || (inv.set(tok, []), inv.get(tok));
      post.push({ idx, w: wt });
    }
    c.w = w;
  });

  return { chars, index, inv, byId, byName, byAlias, n: N };
}

/** Resolve a written name (canonical name or a unique alias) to a character id, or null. */
export function resolveName(roster, name) {
  const k = fold(name);
  if (!k || !roster) return null;
  const toks = simpleTokens(k);
  if (!toks.length) return null;
  const bucket = roster.index.get(toks[0]);
  if (bucket) {
    const key = toks.join(" ");
    for (const e of bucket) {
      if (e.tokens.length !== toks.length) continue;
      if (e.tokens.join(" ") !== key) continue;
      if (e.owners.length === 1) return roster.chars[e.owners[0]].i;
      const hit = e.owners.find(ci => roster.chars[ci].dflt.includes(key));
      return hit === undefined ? null : roster.chars[hit].i;
    }
  }
  // a name too ordinary to index ("Will", "Mercy") still resolves on an exact, unambiguous match
  const ids = roster.byName.get(k);
  return ids && ids.length === 1 ? ids[0] : null;
}

/* ---------- scanning one text ---------- */
function nearestDist(sorted, target) {
  if (!sorted || !sorted.length) return Infinity;
  let lo = 0, hi = sorted.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1, v = sorted[mid];
    if (v === target) return 0;
    if (v < target) lo = mid + 1; else hi = mid - 1;
  }
  const l = hi >= 0 ? target - sorted[hi] : Infinity;
  const r = lo < sorted.length ? sorted[lo] - target : Infinity;
  return Math.min(l, r);
}
function pushPara(map, idx, para) {
  const a = map.get(idx);
  if (!a) { map.set(idx, [para]); return; }
  if (a[a.length - 1] !== para) a.push(para);
}

/**
 * Find every character mentioned in `text`. Synchronous; `graph` (from learnGraph) is optional and
 * only helps when a shared name has no local evidence.
 * Returns hits with offsets, an aggregated cast, plus the presence vectors indexStory uses.
 */
export function scan(roster, text, graph) {
  const t = String(text == null ? "" : text);
  const { tokens, starts, ends, paras, cap } = tokenize(t);
  const n = tokens.length, C = roster.chars.length;
  const present = new Uint8Array(C), strong = new Uint8Array(C), score = new Float64Array(C);
  const strongParas = new Map(), amb = [], hits = [];
  const index = roster.index;

  /* pass 1 — names, longest match first */
  for (let i = 0; i < n; i++) {
    const bucket = index.get(tokens[i]);
    if (!bucket) continue;
    let e = null;
    for (let b = 0; b < bucket.length; b++) {
      const cand = bucket[b], len = cand.tokens.length;
      if (len === 1 && !cap[i]) continue;
      if (i + len > n) continue;
      if (cand.tokens[0] === "the" && !cap[i + len - 1]) continue;
      let ok = true;
      for (let k = 1; k < len; k++) if (tokens[i + k] !== cand.tokens[k]) { ok = false; break; }
      if (ok) { e = cand; break; }
    }
    if (!e) continue;
    const len = e.tokens.length;
    if (e.owners.length === 1) {
      const ci = e.owners[0];
      present[ci] = 1; strong[ci] = 1;
      const val = e.explicit ? 100 : 50;
      score[ci] += val;
      pushPara(strongParas, ci, paras[i]);
      hits.push({ idx: ci, id: roster.chars[ci].i, start: starts[i], end: ends[i + len - 1], s: t.slice(starts[i], ends[i + len - 1]), k: e.kind, w: val });
    } else {
      amb.push({ pos: i, len, entry: e });
    }
    i += len - 1;
  }

  /* chapter-wide clue totals — a small tie-breaker only */
  const mass = new Float64Array(C);
  for (let i = 0; i < n; i++) {
    const post = roster.inv.get(tokens[i]);
    if (!post) continue;
    const f = cap[i] ? 1.25 : 1;
    for (let p = 0; p < post.length; p++) mass[post[p].idx] += post[p].w * f;
  }

  /* pass 2 — settle shared names from the surrounding prose */
  let unresolved = 0;
  for (const { pos, len, entry } of amb) {
    const para = paras[pos];
    const from = Math.max(0, pos - LOCAL_WINDOW), to = Math.min(n - 1, pos + len - 1 + LOCAL_WINDOW);
    let best = -1, bestVal = 0, second = 0;
    for (const ci of entry.owners) {
      const ch = roster.chars[ci];
      let local = 0;
      for (let j = from; j <= to; j++) {
        if (j >= pos && j < pos + len) continue;
        const w = ch.w.get(tokens[j]);
        if (!w) continue;
        local += (w * (paras[j] === para ? 1.5 : 0.7) * (cap[j] ? 1.25 : 1)) / (1 + 0.12 * Math.abs(j - pos));
      }
      const gap = nearestDist(strongParas.get(ci), para);
      if (Number.isFinite(gap)) local += 18 * Math.exp(-0.35 * gap);
      let manual = 0;
      for (const rel of ch.related) if (strong[rel]) manual += 5;
      let learned = 0;
      if (graph) { const row = graph.get(ci); if (row) for (const [peer, w] of row) if (strong[peer]) learned += w; }
      // co-occurrence alone is not evidence that this character is meant
      if (local === 0 && manual === 0) continue;
      let sc = local + Math.min(MAX_RELATION_BONUS, manual + learned) + Math.min(MAX_CHAPTER_BONUS, Math.log1p(mass[ci]) * 0.5);
      if (ch.dflt.includes(entry.tokens.join(" "))) sc *= DEFAULT_EDGE;
      if (sc > bestVal) { second = bestVal; bestVal = sc; best = ci; }
      else if (sc > second) second = sc;
    }
    const surface = t.slice(starts[pos], ends[pos + len - 1]);
    if (best !== -1 && bestVal >= MIN_CONFIDENCE && bestVal >= second * MIN_MARGIN_RATIO) {
      present[best] = 1;
      score[best] += bestVal;
      pushPara(strongParas, best, para);
      hits.push({ idx: best, id: roster.chars[best].i, start: starts[pos], end: ends[pos + len - 1], s: surface, k: "context", w: bestVal });
      continue;
    }
    const name = entry.tokens.join(" ");
    const fb = entry.owners.find(ci => roster.chars[ci].dflt.includes(name));
    if (fb !== undefined) {
      present[fb] = 1;
      score[fb] += MIN_CONFIDENCE;
      hits.push({ idx: fb, id: roster.chars[fb].i, start: starts[pos], end: ends[pos + len - 1], s: surface, k: "default", w: MIN_CONFIDENCE });
    } else unresolved++;
  }

  /* aggregate: most-mentioned first, with the forms each name took in the prose */
  const byIdx = new Map();
  for (const h of hits) {
    let c = byIdx.get(h.idx);
    if (!c) byIdx.set(h.idx, c = { idx: h.idx, i: h.id, n: roster.chars[h.idx].n, aka: roster.chars[h.idx].aka, g: roster.chars[h.idx].g, score: 0, count: 0, forms: new Map(), kinds: new Set() });
    c.count++; c.score += h.w; c.kinds.add(h.k);
    const f = c.forms.get(h.s);
    if (f) f.n++; else c.forms.set(h.s, { s: h.s, n: 1, k: h.k });
  }
  const cast = [...byIdx.values()]
    .sort((a, b) => b.score - a.score || b.count - a.count || a.n.localeCompare(b.n))
    .map(c => ({
      idx: c.idx, i: c.i, n: c.n, aka: c.aka, g: c.g, score: Math.round(c.score * 100) / 100, count: c.count,
      kinds: [...c.kinds],
      as: [...c.forms.values()].sort((a, b) => b.n - a.n || b.s.length - a.s.length).map(f => ({ s: f.s, n: f.n, k: f.k })),
    }));
  hits.sort((a, b) => a.start - b.start);
  return { hits, cast, present, strong, score, ambiguous: amb.length, unresolved, tokens: n };
}

/** Convenience: scan a text with the shared roster. */
export async function scanText(text, graph) {
  const roster = await getRoster();
  return scan(roster, text, graph);
}

/* ---------- a whole project ---------- */
function lean(s, roster) {
  const present = [], strong = [];
  for (let i = 0; i < roster.chars.length; i++) {
    if (s.present[i]) present.push(i);
    if (s.strong[i]) strong.push(i);
  }
  return { present, strong, score: s.score, ambiguous: s.ambiguous > 0 };
}

/** Characters who keep company across chapters — a PMI graph over the clear mentions. */
export function learnGraph(roster, scans) {
  const C = roster.chars.length;
  const single = new Map(), pairs = new Map();
  let chapters = 0;
  for (const s of scans) {
    if (!s || !s.strong) continue;
    chapters++;
    const active = s.strong.slice().sort((a, b) => s.score[b] - s.score[a]).slice(0, 40);
    for (const i of active) single.set(i, (single.get(i) || 0) + 1);
    for (let a = 0; a < active.length; a++) {
      for (let b = a + 1; b < active.length; b++) {
        const i = Math.min(active[a], active[b]), j = Math.max(active[a], active[b]);
        const key = i * C + j;
        pairs.set(key, (pairs.get(key) || 0) + 1);
      }
    }
  }
  const graph = new Map();
  const link = (from, to, w) => { const row = graph.get(from) || (graph.set(from, new Map()), graph.get(from)); row.set(to, w); };
  for (const [key, co] of pairs) {
    if (co < 2) continue;
    const i = Math.floor(key / C), j = key % C;
    const pmi = Math.log(((co + 0.25) * chapters) / ((single.get(i) || 1) * (single.get(j) || 1) + 0.5));
    if (pmi <= 0) continue;
    const w = Math.min(MAX_RELATION_BONUS, pmi * 2.4);
    link(i, j, w); link(j, i, w);
  }
  return graph;
}

/**
 * Index a story's chapters in order: who appears where, and who is new in each chapter.
 * `chapters` is [{ id, text }]. Returns { roster, rows, byCh, firstAt, titles }.
 */
export async function indexStory(chapters) {
  const roster = await getRoster();
  const list = (chapters || []).map((c, k) => ({ id: String(c.id == null ? k : c.id), text: String(c.text == null ? "" : c.text) }));
  const base = list.map(c => lean(scan(roster, c.text), roster));
  const graph = list.length > 1 ? learnGraph(roster, base) : null;
  const scans = graph ? base.map((s, k) => (s.ambiguous ? lean(scan(roster, list[k].text, graph), roster) : s)) : base;

  const firstAt = new Map(), titles = new Map(), byCh = new Map(), rows = [];
  scans.forEach((s, k) => {
    const ch = list[k];
    const order = s.present.slice().sort((a, b) => s.score[b] - s.score[a]);
    const ids = [], first = [], scores = {};
    for (const idx of order) {
      const id = roster.chars[idx].i;
      ids.push(id);
      scores[id] = Math.round(s.score[idx] * 100) / 100;
      if (!firstAt.has(id)) { firstAt.set(id, ch.id); first.push(id); }
      const t = titles.get(id) || (titles.set(id, []), titles.get(id));
      t.push(ch.id);
    }
    const row = { id: ch.id, ids, first, scores };
    rows.push(row);
    byCh.set(ch.id, row);
  });
  return { roster, rows, byCh, firstAt, titles };
}

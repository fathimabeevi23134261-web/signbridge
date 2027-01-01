// Downloads the training videos for the 100 words and 100 sentences from Kaggle
// copies of two public datasets (no account needed). About 11 GB.
//
//   node scripts/download-isl.mjs words       INCLUDE (AI4Bharat, CC BY 4.0, https://zenodo.org/records/4010759), small MP4 copies
//   node scripts/download-isl.mjs sentences   ISL-CSLTR (Elakkiya R, Natarajan B, CC BY 4.0, https://data.mendeley.com/datasets/kcmpdxky7p/1)
//
// Writes datasets/words/<word>/g<signer group>_<camera number>.mp4 and
// datasets/sentences/<sentence>/<original file name>. Run again to resume.
//
// The word copies also hold clips cut from YouTube lessons. Those belong to
// their channels and are not used: only files named include_MVI_* are taken.

import { createWriteStream, existsSync, mkdirSync, renameSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const root = resolve(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const API = "https://www.kaggle.com/api/v1/datasets";
const set = process.argv[2];
const REF = { words: "vishalveer/isl-sign-recognition-videos", sentences: "drblack00/isl-csltr-indian-sign-language-dataset" }[set];
if (!REF) throw new Error("say words or sentences");
const JOBS = set === "words" ? 6 : 3;
/** Words that are candidates for the vocabulary: every clip. Of all other words three clips are taken, as "some other sign". */
const WORDS =
  "good-morning,good-afternoon,good-evening,good-night,hello,thank-you,how-are-you,i,you,he,she,we,they,mother,father,brother,sister,son,daughter,baby,family,grandfather,grandmother,husband,wife,friend,boy,girl,man,woman,child,parent,neighbour,teacher,student,doctor,patient,police,manager,job,house,school,hospital,office,market,restaurant,bank,temple,library,park,city,train-station,india,store-or-shop,university,location,good,bad,hot,cold,new,old,big-large,small-little,fast,slow,sick,healthy,young,long,tall,short,wet,dry,warm,cool,car,bus,train,plane,bicycle,boat,train-ticket,today,tomorrow,yesterday,morning,afternoon,evening,night,time,week,month,year,monday,sunday,book,pen,door,window,bed,table,chair,key,bag,gift,bathroom,kitchen,photograph,telephone,cell-phone,computer,television,clock,camera,money,medicine,price,marriage,god,peace,sport,newspaper,exercise,sign,dog,cat,bird,fish,cow,red,green,blue,black,white,yellow,shirt,shoes,dress,summer,winter".split(",");

const files = [];
let token = "";
do {
  const r = await fetch(`${API}/list/${REF}?pageSize=1000${token ? `&pageToken=${encodeURIComponent(token)}` : ""}`);
  if (!r.ok) throw new Error(`file list: HTTP ${r.status}`);
  const j = await r.json();
  files.push(...j.datasetFiles.map((f) => ({ name: f.name, size: f.totalBytes })));
  token = j.nextPageTokenNullable ?? "";
} while (token);

const jobs = [];
if (set === "words") {
  const byWord = {};
  for (const f of files) {
    const m = f.name.match(/\/words\/([^/]+)\/include_MVI_(\d+)\.mp4$/);
    if (m) (byWord[m[1]] ??= []).push({ ...f, n: Number(m[2]) });
  }
  for (const [word, clips] of Object.entries(byWord)) {
    clips.sort((a, b) => a.n - b.n);
    // consecutive camera numbers are one person's takes (see download-include.mjs)
    let group = 0;
    clips.forEach((c, i) => {
      if (i === 0 || c.n - clips[i - 1].n > 2) group++;
      c.out = join(root, "datasets/words", word, `g${group}_${c.n}.mp4`);
    });
    jobs.push(...(WORDS.includes(word) ? clips : clips.filter((_, i) => i % Math.ceil(clips.length / 3) === 0)));
  }
  console.log("not in this copy:", WORDS.filter((w) => !byWord[w]).join(", ") || "-");
} else {
  for (const f of files) {
    const m = f.name.match(/Videos_Sentence_Level\/([^/]+)\/([^/]+\.(?:mp4|mov|avi|mkv))$/i);
    if (m) jobs.push({ ...f, out: join(root, "datasets/sentences", m[1], m[2]) });
  }
}

const todo = jobs.filter((j) => !existsSync(j.out)).sort((a, b) => a.size - b.size);
const total = todo.length;
console.log(`${jobs.length} clips, ${(jobs.reduce((s, j) => s + j.size, 0) / 1e9).toFixed(1)} GB; ${total} left`);
let done = 0;
let failed = 0;
let refused = 0;
await Promise.all(
  Array.from({ length: JOBS }, async () => {
    while (todo.length && refused < 20) {
      const j = todo.shift();
      mkdirSync(join(j.out, ".."), { recursive: true });
      for (let attempt = 1; attempt <= 8; attempt++) {
        try {
          // slow connections are cut off after a while: go on from where the file stopped
          let have = existsSync(`${j.out}.part`) ? statSync(`${j.out}.part`).size : 0;
          if (have >= j.size) have = 0;
          const r = await fetch(`${API}/download/${REF}/${encodeURIComponent(j.name)}`, have ? { headers: { Range: `bytes=${have}-` } } : {});
          if (r.status === 403 || r.status === 429) refused++;
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          await pipeline(Readable.fromWeb(r.body), createWriteStream(`${j.out}.part`, { flags: r.status === 206 ? "a" : "w" }));
          if (statSync(`${j.out}.part`).size !== j.size) throw new Error("incomplete file");
          renameSync(`${j.out}.part`, j.out);
          refused = 0;
          break;
        } catch (e) {
          if (attempt === 8) {
            failed++;
            console.log(`failed ${j.name}: ${e.message}`);
          } else await new Promise((res) => setTimeout(res, 4000 * attempt));
        }
      }
      if (++done % 50 === 0) console.log(`${done}/${total}`);
    }
  }),
);
console.log(refused >= 20 ? "stopped: the server refuses downloads for now, run again later" : `done, ${failed} failed`);

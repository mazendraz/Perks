/**
 * Writes the recording script for the mascot's staff guide (docs/mascot-voice-script.md):
 * every line he says, with the file name its recording must have.
 *   npm run guide:script
 */
import { writeFileSync } from 'node:fs';
import { allLines } from '../apps/web/src/guide/guides.js';
import { RECORDED_VOICE as MASCOT_VOICE } from '../apps/web/src/guide/voice.js';

const lines = allLines();
let out = `# سكريبت صوت Perks — شرح الكاشير وصاحب المحل

اتولّد من \`apps/web/src/guide/guides.ts\` (\`npm run guide:script\`). لو غيّرت كلام هناك، شغّل الأمر تاني.

**إزاي تسجّل:**
- كل سطر = ملف صوت لوحده، بصيغة **mp3**، واسم الملف هو اللي في عمود "اسم الملف" بالظبط.
- بنبرة الشخصية بتاعتنا: ودود، سريع وواضح، كأنه واقف جنب الكاشير. من غير مقدمات ولا مزيكا.
- سيب ربع ثانية سكوت بس في الأول والآخر.
- ابعت الملفات كلها، وهي هتتحط في \`apps/web/public/mascot/voice/\`.

عدد السطور: **${lines.length}** (اللي متسجّل منها: ${lines.filter((l) => MASCOT_VOICE.has(l.line.voice)).length})

`;
let group = '';
let n = 0;
for (const { group: g, line } of lines) {
  if (g !== group) {
    group = g;
    out += `\n## ${g}\n\n| # | اسم الملف | الجملة | |\n|---|---|---|---|\n`;
  }
  n += 1;
  const done = MASCOT_VOICE.has(line.voice) ? '✅' : '';
  out += `| ${n} | \`${line.voice}.mp3\` | ${line.ar} | ${done} |\n`;
}
writeFileSync('docs/mascot-voice-script.md', out);
console.log(`docs/mascot-voice-script.md: ${lines.length} lines`);

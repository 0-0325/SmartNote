/**
 * 메모 이미지 → 씬 그래프 JSON (+ 다시 그린 SVG, 미리보기 HTML)
 *
 *   npm run scene -- <image.png> [--out <dir>] [--detection <file.json>] [--save-detection <file.json>]
 *
 *   --detection       모델을 부르지 않고 저장해 둔 비전 결과를 쓴다 (재현·시험용)
 *   --save-detection  이번에 받은 비전 결과를 저장한다
 *   --cutout <all|fidelity|none>  누끼 정책. 기본 all: 도형·그림은 모두 원본 누끼, 화살표·연결선만 객체
 *   --fidelity <0~1>  --cutout fidelity일 때 기준 (기본 0.55)
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { checkDetection, type Detection } from "../../shared/scene.js";
import { sceneToSvg } from "../../shared/sceneSvg.js";
import { decodePng } from "./png.js";
import { refine } from "../../shared/raster/refine.js";
import { SCENE_MODEL, detectObjects } from "./detect.js";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const input = process.argv.slice(2).find((a, i, all) => !a.startsWith("--") && !all[i - 1]?.startsWith("--"));
  if (!input) {
    console.error("사용법: npm run scene -- <image.png> [--out dir] [--detection file.json] [--save-detection file.json]");
    process.exit(2);
  }
  const name = path.basename(input, path.extname(input));
  const outDir = arg("--out") ?? path.dirname(input);
  const raster = decodePng(fs.readFileSync(input));

  let det: Detection;
  let model: string;
  const recorded = arg("--detection");
  if (recorded) {
    const file = JSON.parse(fs.readFileSync(recorded, "utf8"));
    det = file.detection ?? file;
    model = file.model ?? "recorded";
    const problems = checkDetection(det);
    if (problems.length) throw new Error("저장된 비전 결과 검사 실패:\n- " + problems.join("\n- "));
    console.log(`비전 결과: ${recorded} (모델 호출 생략)`);
  } else {
    console.log(`비전 단계: ${SCENE_MODEL} 호출 중…`);
    det = await detectObjects(new Anthropic(), raster, path.basename(input));
    model = SCENE_MODEL;
    const save = arg("--save-detection");
    if (save) fs.writeFileSync(save, JSON.stringify({ model, detection: det }, null, 2));
  }

  const fid = arg("--fidelity"), cut = arg("--cutout");
  if (cut && !["all", "fidelity", "none"].includes(cut)) throw new Error("--cutout은 all, fidelity, none 가운데 하나");
  const { doc, warnings } = refine(raster, det, {
    name: path.basename(input), model,
    ...(cut ? { cutout: cut as "all" | "fidelity" | "none" } : {}),
    ...(fid != null ? { fidelityThreshold: Number(fid) } : {}),
  });
  fs.mkdirSync(outDir, { recursive: true });
  const base = path.join(outDir, name);
  fs.writeFileSync(`${base}.scene.json`, JSON.stringify(doc, null, 2));
  fs.writeFileSync(`${base}.clean.svg`, sceneToSvg(doc, { mode: "clean" }));
  fs.writeFileSync(`${base}.ink.svg`, sceneToSvg(doc, { mode: "ink" }));
  fs.writeFileSync(`${base}.boxes.svg`, sceneToSvg(doc, { mode: "ink", boxes: true }));

  const counts = doc.objects.reduce<Record<string, number>>((m, o) => ((m[o.type] = (m[o.type] ?? 0) + 1), m), {});
  console.log(`객체 ${doc.objects.length}개 ${JSON.stringify(counts)}, 관계 ${doc.relations.length}개`);
  for (const w of warnings) console.warn("주의: " + w);
  console.log(`→ ${base}.scene.json / .clean.svg / .ink.svg / .boxes.svg`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

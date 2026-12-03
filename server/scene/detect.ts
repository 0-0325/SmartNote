/** 비전 단계: 메모 이미지를 Claude에 보내 객체·관계(Detection)를 구조화 출력으로 받는다 */
import Anthropic from "@anthropic-ai/sdk";
import { DETECTION_JSON_SCHEMA, checkDetection, type Detection } from "../../shared/scene.js";
import { SCENE_PROMPT, buildSceneUserText } from "../../shared/scenePrompts.js";
import { encodePng, withGrid, type Raster } from "../../shared/raster/raster.js";
import "./png.js";

export const SCENE_MODEL = "claude-opus-5-5";

export async function detectObjects(client: Anthropic, raster: Raster, name?: string): Promise<Detection> {
  const image = encodePng(withGrid(raster));
  const msg = await client.beta.messages.create({
    model: SCENE_MODEL,
    max_tokens: 16000,
    system: SCENE_PROMPT,
    output_config: {
      effort: "high",
      format: { type: "json_schema", schema: DETECTION_JSON_SCHEMA as unknown as Record<string, unknown> },
    },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/png", data: image } },
          { type: "text", text: buildSceneUserText(raster.width, raster.height, name) },
        ],
      },
    ],
  });
  if (msg.stop_reason === "refusal") throw new Error("모델이 이 이미지를 분석하지 않았습니다.");
  if (msg.stop_reason === "max_tokens") throw new Error("모델 출력이 길이 제한에 걸려 잘렸습니다.");
  const text = msg.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  const det = JSON.parse(text) as Detection;
  const problems = checkDetection(det);
  if (problems.length) throw new Error("모델 결과 검사 실패:\n- " + problems.join("\n- "));
  return det;
}

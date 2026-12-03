/** 서버(Node)용 PNG 인코딩·디코딩: pngjs */
import { PNG } from "pngjs";
import { setPngEncoder } from "../../shared/raster/png.js";
import { rasterFromRgba, type Raster } from "../../shared/raster/raster.js";

setPngEncoder((rgba, width, height) => {
  const png = new PNG({ width, height });
  png.data.set(rgba);
  return PNG.sync.write(png).toString("base64");
});

export function decodePng(buf: Buffer): Raster {
  const png = PNG.sync.read(buf);
  return rasterFromRgba(png.width, png.height, png.data);
}

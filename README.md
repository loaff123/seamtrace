# Seamtrace

[Try Seamtrace · 在线体验](https://loaff123.github.io/seamtrace/)

A 20° rectangle between 170°E and 170°W can span 340° on a flat map. Paste a local GeoJSON polygon, check which way its edges should go, then cut it at 180° and trace every new boundary.

## Try the offline Fiji replay

Run `node cli.mjs` with Node 22.12+ in the source directory. No installation or network required. The example joins two Natural Earth pieces and keeps the third island separate. Cutting the reconstruction recovers every original undirected edge.

```text
Parts 3, retained holes 0, seam pairs 1
Planar area (deg^2) 1.6395115592695 -> 1.6395115592695
Latitude -16.555217 to -16.067133 | source 0/0/3 to 0/0/8
```

```sh
echo '{"type":"Polygon","coordinates":[[[170,40],[-170,40],[-170,50],[170,50],[170,40]]]}' > box.geojson
node cli.mjs --geojson box.geojson
node cli.mjs --json comb > trace.json
node cli.mjs --verify trace.json
sh tests/run.sh
```

The box produces two faces with a combined planar area of 200 square degrees. Replace the path with your geometry or use a built-in name (`box`, `comb`, `fiji`, `local`, `invalid`). Verification repeats the cut using the embedded input. It checks consistency only. Reports contain the original coordinates.

## Inspect a crossing

Serve the standalone files over HTTP. From a fresh checkout run

```sh
mkdir -p preview
sh tests/static.sh preview/seamtrace
python3 -m http.server 8000 --bind 127.0.0.1 --directory preview
```

Visit [the local inspector](http://127.0.0.1:8000/seamtrace/). Choose **Raw**, then **Unwrapped**, then **Cut**. In the synthetic inlets example, step to pair 2. The white edges connect the coast to the former lagoon on both sides. One separate hole survives. Use Tab and Enter or tap the arrows. Download the MultiPolygon or the report. Each cut runs in this browser.

## Scope and evidence

- Supply only `type` and `coordinates` for a Polygon or MultiPolygon. Closed simple rings, longitude then latitude, at most 12 decimals after JSON parsing. Longitude ±180°, latitude strictly between poles. Limit 1,000,000 bytes, 128 polygons, 128 rings per polygon and 3,000 total vertices excluding closing copies.
- Use straight segments on a local longitude/latitude plane. Each edge takes the shorter longitude direction. Every unwrapped polygon must be narrower than 180°. Check intent manually. Broad shapes may silently become their narrow alternatives. Exclude polar, geodesic and globe-spanning work.
- Boundaries must be separate in the output plane. A hole tangent to a cut or two cuts rounding to one point can cause rejection. Large outputs may exceed the input limits. Use a GIS for larger datasets.
- On 216 synthetic inputs, a per-ring clipper passed 144. Seamtrace and GDAL with Pacific preprocessing both passed 216. The inspector adds edge provenance, closure pairing and downloadable replay. See [measurements and reproduction](REPORT.md), [gates](ACCEPTANCE.md), [data notes](NOTICE.md) and [MIT license](LICENSE).

## 简体中文

东经 170° 到西经 170° 的矩形本来只宽 20°，平面地图直接连线可能画出 340°。Seamtrace 可以在 180° 经线切开局部多边形，逐条查看新闭合边对应的原始边。

在源码目录运行 `node cli.mjs` 即可离线回放斐济案例，需 Node 22.12 或更新版本。将 Natural Earth 的两个片段接合后再切开，得到 3 个面，恢复原始无向边，切口纬度从 −16.555217° 到 −16.067133°。上方命令可用自己的文件替换 box.geojson。用 `sh tests/run.sh` 离线验证。

按上面的静态服务命令启动后打开本地链接，切换到简体中文。依次查看原始、连续、分片视图，在默认案例中切到第 2 对切口。跨线泻湖变成两个凹口，另一个孔洞仍然封闭。可用触屏或 Tab 和回车操作。页面在浏览器内计算。GeoJSON 下载只包含分片，报告包含原坐标和来源索引。复核只能检查内部一致性。

仅接受含 type 和 coordinates 的二维 Polygon 或 MultiPolygon。按经度、纬度排列，闭环且不自交。最多 12 位小数、100 万字节、128 个多边形、每个多边形 128 个环，总计 3,000 个顶点，不计闭合副本。经度在 ±180° 内，纬度不含两极。沿经度短方向直线连接，每个面展开后宽度须小于 180°。请先核实原意，宽区域可能被误读。孔洞与切线相切或切点舍入重合时可能拒绝输入。面积只用于经纬度平面检查，不能推算地表面积。

216 个模拟输入中，朴素逐环裁剪通过 144 例，预先展开经度的 GDAL 和本工具均通过全部案例。差异在于能直接追踪每条边和回放切分过程。完整对照和复现步骤见 [技术报告](REPORT.md)。

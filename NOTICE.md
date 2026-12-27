# Data and methods

The Fiji coordinate data in tests/fiji.json are the geometry of the ADMIN = Fiji feature from [Natural Earth 1:110m countries](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson), [public domain](https://www.naturalearthdata.com/about/terms-of-use/). SHA-256 of our extracted fixture is 9abe4ae87a690a644f78aa383a6a9ce839aa83663b836245ded3478f8c4124d7. The demo removes the shared meridian edge of two pieces and preserves both endpoints. It is a reconstruction for testing, unsuitable for navigation or boundary decisions.

The box uses the dimensions in [RFC 7946 §3.1.9](https://www.rfc-editor.org/rfc/rfc7946.html#section-3.1.9). Other examples are synthetic. See also [GDAL wrap options](https://gdal.org/en/stable/doxygen/classOGRGeometryFactory.html) and [antimeridian](https://pypi.org/project/antimeridian/).

Original software and documentation use the MIT license. No dependencies are bundled. Optional tests use Playwright (Apache-2.0), axe-core (MPL-2.0), optional fsevents (MIT), NumPy and Shapely (BSD-3-Clause), GEOS (LGPL), GDAL (MIT-style) and a separately installed Chromium browser.

## 简体中文

斐济坐标取自 Natural Earth 公有领域数据。示例将两个片段沿公共边接合，保留端点供回放验证，不适合导航或边界判定。矩形采用 RFC 7946 的尺寸，其余示例为模拟几何。项目代码按 MIT 许可发布，未打包测试依赖。

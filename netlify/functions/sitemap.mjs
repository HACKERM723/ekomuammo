// Netlify URL muhit o‘zgaruvchisi ishlab chiqarish domenini bildiradi.
export default async function sitemap(request) {
  const site = process.env.URL || new URL(request.url).origin;
  const home = new URL("/", site).href.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${home}</loc></url>
</urlset>`;
  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600"
    }
  });
}

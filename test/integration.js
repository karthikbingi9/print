import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PDFDocument } from "pdf-lib";
const base = process.env.PUBLIC_URL || "http://localhost:3000";
async function request(path, method = "GET", data, cookie) {
  const headers = { Origin: base };
  if (cookie) headers.Cookie = cookie;
  if (data && !(data instanceof FormData)) {
    headers["Content-Type"] = "application/json";
    data = JSON.stringify(data);
  }
  return fetch(base + path, { method, headers, body: data });
}
test("register, QR upload, track, tenant isolation and order lifecycle", async () => {
  const pass = "integration-only-password";
  const reg = async () => {
    const r = await request("/api/register", "POST", {
      email: randomUUID() + "@example.test",
      password: pass,
      name: "Sample shop",
      address: "Test",
      phone: "Test",
    });
    assert.equal(r.status, 200);
    return r.headers.get("set-cookie").split(";")[0];
  };
  const a = await reg(),
    b = await reg();
  const shop = (
    await (await request("/api/business", "GET", undefined, a)).json()
  ).shop;
  assert.equal(
    (await request("/api/business/qr/png", "GET", undefined, a)).status,
    200,
  );
  const pdf = await PDFDocument.create();
  pdf.addPage();
  const f = new FormData();
  f.append(
    "files",
    new Blob([await pdf.save()], { type: "application/pdf" }),
    "sample.pdf",
  );
  f.append(
    "order",
    JSON.stringify({
      customer: "Sample customer",
      contact: "",
      instructions: "",
      settings: [
        {
          mode: "bw",
          copies: 1,
          range: "all",
          duplex: false,
          paper: "A4",
          orientation: "portrait",
        },
      ],
    }),
  );
  const created = await request(
    "/api/shop/" + shop.slug + "/orders",
    "POST",
    f,
  );
  assert.equal(created.status, 201);
  const o = await created.json();
  assert.equal(o.estimated, 200);
  const queue = await (
    await request("/api/orders", "GET", undefined, a)
  ).json();
  const order = queue.orders.find((x) => x.id === o.id);
  assert.ok(order);
  assert.equal(queue.hasMore, false);
  assert.equal("tracking_hash" in order, false);
  const search = async (query) =>
    (
      await (await request("/api/orders?" + query, "GET", undefined, a)).json()
    ).orders.map((item) => item.id);
  assert.deepEqual(await search("q=SAMPLE.PDF&status=Pending"), [o.id]);
  assert.deepEqual(await search("status=Completed"), []);
  assert.deepEqual(await search("offset=1"), []);
  assert.deepEqual(await search("q=%25"), []);
  assert.equal(
    (await request("/api/orders?offset=-1", "GET", undefined, a)).status,
    400,
  );
  const other = await (
    await request("/api/orders", "GET", undefined, b)
  ).json();
  assert.equal(
    other.orders.some((x) => x.id === o.id),
    false,
  );
  assert.equal(
    (
      await request(
        "/api/documents/" + order.documents[0].id,
        "GET",
        undefined,
        b,
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await request(
        "/api/documents/" + order.documents[0].id,
        "GET",
        undefined,
        a,
      )
    ).status,
    200,
  );
  assert.equal(
    (await request("/api/orders/" + o.id, "PATCH", { status: "Completed" }, a))
      .status,
    409,
  );
  for (const status of [
    "Accepted",
    "Printing",
    "Ready for Collection",
    "Completed",
  ])
    assert.equal(
      (await request("/api/orders/" + o.id, "PATCH", { status }, a)).status,
      204,
    );
  const tracked = await (
    await request("/api/track", "POST", { tracking: o.tracking })
  ).json();
  assert.equal(tracked.status, "Completed");
  const usage = async () =>
    (await (await request("/api/business", "GET", undefined, a)).json())
      .subscription.used_pages;
  const second = await (
    await request("/api/shop/" + shop.slug + "/orders", "POST", f)
  ).json();
  assert.equal(await usage(), 2);
  const cancel = (reason) =>
    request(
      "/api/orders/" + second.id,
      "PATCH",
      { status: "Cancelled", reason },
      a,
    );
  assert.equal((await cancel(" ")).status, 400);
  assert.equal(await usage(), 2);
  await Promise.all([cancel("Duplicate"), cancel("Duplicate")]).then(
    (results) => results.forEach((r) => assert.equal(r.status, 204)),
  );
  assert.equal(await usage(), 1);
  assert.equal((await request("/api/admin", "GET", undefined, a)).status, 403);
});

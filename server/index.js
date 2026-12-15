import express from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import multer from "multer";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import QRCode from "qrcode";
import nodemailer from "nodemailer";
import { pool, transaction } from "./db.js";
import {
  hash,
  token,
  passwordHash,
  passwordValid,
  quote,
  summarize,
  canTransition,
  entitled,
  signatureValid,
} from "./core.js";
import * as storage from "./storage.js";
const app = express(),
  prod = process.env.NODE_ENV === "production",
  origin = new URL(process.env.PUBLIC_URL || "http://localhost:3000").origin;
if (
  prod &&
  (!origin.startsWith("https://") ||
    !process.env.DATABASE_URL ||
    !process.env.S3_BUCKET)
)
  throw Error(
    "Production requires HTTPS PUBLIC_URL, DATABASE_URL and private S3_BUCKET",
  );
if (process.env.TRUST_PROXY === "1") app.set("trust proxy", 1);
const fail = (status, message) => Object.assign(Error(message), { status });
const one = async (db, sql, params = []) =>
  (await db.query(sql, params)).rows[0];
const uuid = z.string().uuid();
const short = z.string().trim().max(200);
const money = z.number().int().min(0).max(10000000);
const pass = z.string().min(12).max(128);
const email = z
  .string()
  .email()
  .max(254)
  .transform((s) => s.toLowerCase());
const cookie = (req) =>
  req.headers.cookie
    ?.split(";")
    .map((s) => s.trim())
    .find((s) => s.startsWith("pf_session="))
    ?.slice(11);
const cookieOpts = {
  httpOnly: true,
  secure: prod,
  sameSite: "strict",
  path: "/",
  maxAge: 86400000,
};
const audit = (db, user, business, action, details = {}) =>
  db.query(
    "INSERT INTO audit_logs(actor,business_id,action,details) VALUES($1,$2,$3,$4)",
    [user, business, action, JSON.stringify(details)],
  );
app.disable("x-powered-by");
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", "blob:", "data:"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        frameSrc: ["'self'", "blob:", "https://api.razorpay.com"],
        scriptSrc: ["'self'", "https://checkout.razorpay.com"],
        connectSrc: ["'self'", "https://api.razorpay.com"],
        objectSrc: ["'none'"],
        upgradeInsecureRequests: prod ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
  }),
);
app.use(
  "/api",
  rateLimit({
    windowMs: 60000,
    limit: 120,
    standardHeaders: "draft-7",
    legacyHeaders: false,
  }),
);
app.use("/api", (_, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
const authLimit = rateLimit({
  windowMs: 15 * 60000,
  limit: 15,
  standardHeaders: "draft-7",
  legacyHeaders: false,
});
async function applyPayment(entity) {
  if (entity.status !== "captured" || entity.currency !== "INR") return;
  await transaction(async (c) => {
    const p = await one(
      c,
      "SELECT * FROM payments WHERE gateway_order=$1 FOR UPDATE",
      [entity.order_id],
    );
    if (!p || p.amount !== entity.amount || p.status === "captured") return;
    await c.query("SELECT id FROM businesses WHERE id=$1 FOR UPDATE", [
      p.business_id,
    ]);
    const current = await one(
      c,
      "SELECT * FROM subscriptions WHERE business_id=$1 ORDER BY created_at DESC LIMIT 1",
      [p.business_id],
    );
    if (current && current.plan_id === "lifetime")
      throw Error("Lifetime already active; reconcile payment manually");
    const expires = p.days
      ? new Date(
          Math.max(
            Date.now(),
            current?.expires_at ? new Date(current.expires_at).getTime() : 0,
          ) +
            p.days * 86400000,
        )
      : null;
    await c.query(
      "INSERT INTO subscriptions(id,business_id,plan_id,expires_at,page_limit) VALUES($1,$2,$3,$4,$5)",
      [randomUUID(), p.business_id, p.plan_id, expires, p.page_limit],
    );
    await c.query(
      "UPDATE payments SET status='captured',gateway_payment=$2 WHERE gateway_order=$1",
      [p.gateway_order, entity.id],
    );
    await audit(c, null, p.business_id, "subscription.captured", {
      payment: entity.id,
    });
  });
}
app.post(
  "/api/payments/webhook",
  express.raw({ type: "application/json", limit: "256kb" }),
  async (req, res) => {
    if (
      !signatureValid(
        req.body,
        process.env.RAZORPAY_WEBHOOK_SECRET,
        req.get("x-razorpay-signature"),
      )
    )
      throw fail(401, "Invalid signature");
    const event = JSON.parse(req.body.toString());
    if (event.event === "payment.captured")
      await applyPayment(event.payload.payment.entity);
    res.sendStatus(204);
  },
);
app.use(express.json({ limit: "64kb" }));
app.use("/api", (req, res, next) => {
  if (
    !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
    req.get("origin") !== origin
  )
    throw fail(403, "Invalid request origin");
  next();
});
async function auth(req, res, next) {
  const t = cookie(req);
  if (!t) throw fail(401, "Sign in required");
  const u = await one(
    pool,
    "SELECT u.id,u.email,u.role,u.business_id,b.suspended FROM sessions s JOIN users u ON u.id=s.user_id LEFT JOIN businesses b ON b.id=u.business_id WHERE s.token_hash=$1 AND s.expires_at>now()",
    [hash(t)],
  );
  if (!u || u.suspended) throw fail(401, "Session unavailable");
  req.user = u;
  next();
}
function business(req, res, next) {
  if (!req.user.business_id || !["owner", "staff"].includes(req.user.role))
    throw fail(403, "Business access required");
  next();
}
function owner(req, res, next) {
  if (req.user.role !== "owner") throw fail(403, "Owner access required");
  next();
}
function admin(req, res, next) {
  if (req.user.role !== "admin")
    throw fail(403, "Administrator access required");
  next();
}
async function session(req, res, u) {
  if (cookie(req))
    await pool.query("DELETE FROM sessions WHERE token_hash=$1", [
      hash(cookie(req)),
    ]);
  const t = token();
  await pool.query(
    "INSERT INTO sessions VALUES($1,$2,now()+interval '1 day')",
    [hash(t), u.id],
  );
  res.cookie("pf_session", t, cookieOpts);
  res.json({ id: u.id, role: u.role });
}
app.get("/health", async (req, res) => {
  await pool.query("SELECT 1");
  res.json({ status: "ok" });
});
app.post("/api/register", authLimit, async (req, res) => {
  const d = z
    .object({
      email,
      password: pass,
      name: short.min(2),
      address: short,
      phone: short,
    })
    .parse(req.body);
  const u = await transaction(async (c) => {
    const id = randomUUID(),
      uid = randomUUID(),
      p = await one(c, "SELECT * FROM plans WHERE id='trial' AND enabled");
    if (!p) throw fail(503, "Registration unavailable");
    await c.query(
      "INSERT INTO businesses(id,slug,name,address,phone) VALUES($1,$2,$3,$4,$5)",
      [id, randomUUID(), d.name, d.address, d.phone],
    );
    await c.query(
      "INSERT INTO users(id,business_id,email,password_hash,role) VALUES($1,$2,$3,$4,'owner')",
      [uid, id, d.email, await passwordHash(d.password)],
    );
    await c.query(
      "INSERT INTO subscriptions(id,business_id,plan_id,page_limit) VALUES($1,$2,$3,$4)",
      [randomUUID(), id, p.id, p.page_limit],
    );
    return { id: uid, role: "owner" };
  });
  await session(req, res, u);
});
app.post("/api/login", authLimit, async (req, res) => {
  const d = z.object({ email, password: z.string().max(128) }).parse(req.body);
  const u = await one(
    pool,
    "SELECT u.*,b.suspended FROM users u LEFT JOIN businesses b ON b.id=u.business_id WHERE email=$1",
    [d.email],
  );
  if (!u || u.suspended || !(await passwordValid(d.password, u.password_hash)))
    throw fail(401, "Invalid email or password");
  await session(req, res, u);
});
app.post("/api/logout", auth, async (req, res) => {
  await pool.query("DELETE FROM sessions WHERE token_hash=$1", [
    hash(cookie(req)),
  ]);
  res.clearCookie("pf_session", { ...cookieOpts, maxAge: undefined });
  res.sendStatus(204);
});
app.get("/api/me", auth, (req, res) => res.json(req.user));
app.post("/api/forgot", authLimit, async (req, res) => {
  const { email: e } = z.object({ email }).parse(req.body);
  if (!process.env.SMTP_URL || !process.env.MAIL_FROM)
    throw fail(503, "Password reset email not configured");
  const u = await one(pool, "SELECT id FROM users WHERE email=$1", [e]);
  if (u) {
    const t = token();
    await pool.query(
      "INSERT INTO resets VALUES($1,$2,now()+interval '30 minutes')",
      [hash(t), u.id],
    );
    await nodemailer
      .createTransport(process.env.SMTP_URL)
      .sendMail({
        from: process.env.MAIL_FROM,
        to: e,
        subject: "PrintFlow password reset",
        text: origin + "/reset#" + t,
      });
  }
  res.json({ message: "If registered, a reset link will be sent." });
});
app.post("/api/reset", authLimit, async (req, res) => {
  const d = z
    .object({ token: z.string().regex(/^[a-f0-9]{64}$/), password: pass })
    .parse(req.body);
  await transaction(async (c) => {
    const r = await one(
      c,
      "DELETE FROM resets WHERE token_hash=$1 AND expires_at>now() RETURNING user_id",
      [hash(d.token)],
    );
    if (!r) throw fail(400, "Reset link expired");
    await c.query("UPDATE users SET password_hash=$2 WHERE id=$1", [
      r.user_id,
      await passwordHash(d.password),
    ]);
    await c.query("DELETE FROM sessions WHERE user_id=$1", [r.user_id]);
    await c.query("DELETE FROM resets WHERE user_id=$1", [r.user_id]);
  });
  res.sendStatus(204);
});
app.get("/api/plans", async (req, res) =>
  res.json(
    (await pool.query("SELECT * FROM plans WHERE enabled ORDER BY amount"))
      .rows,
  ),
);
app.get("/api/shop/:slug", async (req, res) => {
  const shop = await one(
    pool,
    "SELECT slug,name,address,phone,bw,colour FROM businesses WHERE slug=$1 AND NOT suspended",
    [uuid.parse(req.params.slug)],
  );
  if (!shop) throw fail(404, "Shop not available");
  res.json(shop);
});
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 5, fields: 2, fieldSize: 32768 },
});
const settings = z.object({
  mode: z.enum(["bw", "colour"]),
  copies: z.number().int().min(1).max(100),
  range: z.string().max(500),
  duplex: z.boolean(),
  paper: z.literal("A4"),
  orientation: z.enum(["portrait", "landscape"]),
});
app.post(
  "/api/shop/:slug/orders",
  rateLimit({ windowMs: 60000, limit: 5 }),
  upload.array("files", 5),
  async (req, res) => {
    const slug = uuid.parse(req.params.slug);
    const d = z
      .object({
        customer: short.min(1),
        contact: short,
        instructions: z.string().max(1000),
        settings: z.array(settings).min(1).max(5),
      })
      .parse(JSON.parse(req.body.order || "{}"));
    if (!req.files?.length || req.files.length !== d.settings.length)
      throw fail(400, "File settings mismatch");
    const checked = [];
    for (const f of req.files) {
      try {
        checked.push(await storage.inspect(f));
      } catch (e) {
        throw fail(400, e.message);
      }
    }
    const stored = [];
    const tracking = token(),
      id = randomUUID();
    try {
      const result = await transaction(async (c) => {
        const shop = await one(
          c,
          "SELECT * FROM businesses WHERE slug=$1 AND NOT suspended FOR UPDATE",
          [slug],
        );
        if (!shop) throw fail(404, "Shop unavailable");
        const sub = await one(
          c,
          "SELECT * FROM subscriptions WHERE business_id=$1 ORDER BY created_at DESC LIMIT 1 FOR UPDATE",
          [shop.id],
        );
        let pages, estimated;
        try {
          ({ pages, estimated } = summarize(
            checked.map((file, i) => quote(d.settings[i], file.pages, shop)),
          ));
        } catch (e) {
          throw fail(400, e.message);
        }
        if (!entitled(sub, pages))
          throw fail(409, "Shop subscription or trial limit reached");
        await c.query(
          "UPDATE subscriptions SET used_pages=used_pages+$2 WHERE id=$1",
          [sub.id, pages],
        );
        await c.query(
          "INSERT INTO orders(id,business_id,subscription_id,tracking_hash,customer,contact,instructions,pages,estimated) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
          [
            id,
            shop.id,
            sub.id,
            hash(tracking),
            d.customer,
            d.contact,
            d.instructions,
            pages,
            estimated,
          ],
        );
        for (let i = 0; i < checked.length; i++) {
          const key = randomUUID(),
            f = req.files[i],
            v = checked[i];
          await storage.put(key, f.buffer, v.mime);
          stored.push(key);
          await c.query(
            "INSERT INTO documents(id,order_id,name,mime,storage_key,size,page_count,settings,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
            [
              randomUUID(),
              id,
              f.originalname.slice(0, 200),
              v.mime,
              key,
              f.size,
              v.pages,
              JSON.stringify(d.settings[i]),
              new Date(
                Date.now() +
                  Number(process.env.RETENTION_MINUTES || 60) * 60000,
              ),
            ],
          );
        }
        return { id, tracking, pages, estimated };
      });
      res.status(201).json(result);
    } catch (e) {
      await Promise.allSettled(stored.map(storage.remove));
      throw e;
    }
  },
);
app.post("/api/track", async (req, res) => {
  const { tracking } = z
    .object({ tracking: z.string().regex(/^[a-f0-9]{64}$/) })
    .parse(req.body);
  const o = await one(
    pool,
    "SELECT o.id,o.status,o.estimated,o.final_amount,o.pages,o.reason,o.updated_at,b.name AS shop FROM orders o JOIN businesses b ON b.id=o.business_id WHERE tracking_hash=$1",
    [hash(tracking)],
  );
  if (!o) throw fail(404, "Order not found");
  res.json(o);
});
app.get("/api/business", auth, business, async (req, res) => {
  const id = req.user.business_id;
  res.json({
    shop: await one(pool, "SELECT * FROM businesses WHERE id=$1", [id]),
    subscription: await one(
      pool,
      "SELECT * FROM subscriptions WHERE business_id=$1 ORDER BY created_at DESC LIMIT 1",
      [id],
    ),
    history: (
      await pool.query(
        "SELECT * FROM subscriptions WHERE business_id=$1 ORDER BY created_at DESC",
        [id],
      )
    ).rows,
    payments: (
      await pool.query(
        "SELECT gateway_order,gateway_payment,amount,status,created_at FROM payments WHERE business_id=$1 ORDER BY created_at DESC",
        [id],
      )
    ).rows,
  });
});
app.patch("/api/business", auth, business, owner, async (req, res) => {
  const d = z
    .object({
      name: short.min(2),
      address: short,
      phone: short,
      bw: money,
      colour: money,
    })
    .parse(req.body);
  await pool.query(
    "UPDATE businesses SET name=$2,address=$3,phone=$4,bw=$5,colour=$6 WHERE id=$1",
    [req.user.business_id, d.name, d.address, d.phone, d.bw, d.colour],
  );
  res.sendStatus(204);
});
app.post("/api/business/rotate-qr", auth, business, owner, async (req, res) => {
  await pool.query("UPDATE businesses SET slug=$2 WHERE id=$1", [
    req.user.business_id,
    randomUUID(),
  ]);
  res.sendStatus(204);
});
app.get("/api/business/qr/:format", auth, business, async (req, res) => {
  const format = z.enum(["png", "svg"]).parse(req.params.format);
  const shop = await one(pool, "SELECT slug FROM businesses WHERE id=$1", [
    req.user.business_id,
  ]);
  const url = origin + "/shop/" + shop.slug;
  res.type(format === "svg" ? "image/svg+xml" : "image/png");
  res.send(
    format === "svg"
      ? await QRCode.toString(url, { type: "svg", margin: 4 })
      : await QRCode.toBuffer(url, { width: 512, margin: 4 }),
  );
});
app.get("/api/orders", auth, business, async (req, res) => {
  const id = req.user.business_id;
  const { offset, q, status } = z
    .object({
      offset: z.coerce.number().int().min(0).max(2147483647).default(0),
      q: z.string().trim().max(200).default(""),
      status: z
        .enum([
          "All",
          "Pending",
          "Accepted",
          "Printing",
          "Ready for Collection",
          "Completed",
          "Cancelled",
        ])
        .default("All"),
    })
    .parse(req.query);
  const orders = (
    await pool.query(
      `SELECT o.id,o.customer,o.contact,o.instructions,o.status,o.pages,o.estimated,o.final_amount,o.paid,o.reason,o.created_at,o.updated_at,COALESCE((SELECT json_agg(json_build_object('id',d.id,'name',d.name,'mime',d.mime,'page_count',d.page_count,'settings',d.settings,'available',d.deleted_at IS NULL AND d.expires_at>now())) FROM documents d WHERE d.order_id=o.id),'[]') AS documents FROM orders o WHERE business_id=$1
 AND ($2='All' OR o.status=$2)
 AND ($3='' OR strpos(lower(concat_ws(' ',o.id,o.customer,o.contact,o.status)),lower($3))>0
 OR EXISTS(SELECT 1 FROM documents d WHERE d.order_id=o.id AND strpos(lower(d.name),lower($3))>0))
 ORDER BY o.created_at DESC,o.id DESC LIMIT 51 OFFSET $4`,
      [id, status, q, offset],
    )
  ).rows;
  const stats = (
    await pool.query(
      "SELECT status,count(*)::int AS count,COALESCE(sum(pages),0)::int AS pages,COALESCE(sum(paid),0)::bigint AS paid FROM orders WHERE business_id=$1 GROUP BY status",
      [id],
    )
  ).rows;
  res.json({ orders: orders.slice(0, 50), hasMore: orders.length > 50, stats });
});
app.patch("/api/orders/:id", auth, business, async (req, res) => {
  const id = uuid.parse(req.params.id),
    d = z
      .object({
        status: z
          .enum([
            "Accepted",
            "Printing",
            "Ready for Collection",
            "Completed",
            "Cancelled",
          ])
          .optional(),
        reason: z.string().max(500).optional(),
        final_amount: money.optional(),
        paid: money.optional(),
      })
      .parse(req.body);
  await transaction(async (c) => {
    const o = await one(
      c,
      "SELECT * FROM orders WHERE id=$1 AND business_id=$2 FOR UPDATE",
      [id, req.user.business_id],
    );
    if (!o) throw fail(404, "Order not found");
    if (d.status && d.status !== o.status && !canTransition(o.status, d.status))
      throw fail(409, "Invalid status transition");
    if (d.reason !== undefined && d.status !== "Cancelled")
      throw fail(400, "Reason is only for cancellations");
    if (d.status === "Cancelled" && !d.reason?.trim())
      throw fail(400, "Cancellation reason required");
    if (d.status === "Cancelled" && ["Pending", "Accepted"].includes(o.status))
      await c.query(
        "UPDATE subscriptions SET used_pages=greatest(0,used_pages-$2) WHERE id=$1",
        [o.subscription_id, o.pages],
      );
    await c.query(
      "UPDATE orders SET status=$2,reason=$3,final_amount=$4,paid=$5,updated_at=now() WHERE id=$1",
      [
        id,
        d.status || o.status,
        d.reason ?? o.reason,
        d.final_amount ?? o.final_amount,
        d.paid ?? o.paid,
      ],
    );
    if (["Completed", "Cancelled"].includes(d.status))
      await c.query(
        "UPDATE documents SET expires_at=least(expires_at,now()+interval '10 minutes') WHERE order_id=$1",
        [id],
      );
    await audit(c, req.user.id, o.business_id, "order.updated", {
      id,
      status: d.status || o.status,
    });
  });
  res.sendStatus(204);
});
app.get("/api/documents/:id", auth, business, async (req, res) => {
  const d = await one(
    pool,
    "SELECT d.* FROM documents d JOIN orders o ON o.id=d.order_id WHERE d.id=$1 AND o.business_id=$2 AND d.deleted_at IS NULL AND d.expires_at>now()",
    [uuid.parse(req.params.id), req.user.business_id],
  );
  if (!d) throw fail(404, "Document unavailable");
  res.type(d.mime);
  res.set(
    "Content-Disposition",
    (req.query.download === "1" ? "attachment" : "inline") +
      "; filename*=UTF-8''" +
      encodeURIComponent(d.name).replace(/['()]/g, escape),
  );
  res.send(await storage.get(d.storage_key));
});
app.delete("/api/documents/:id", auth, business, async (req, res) => {
  const d = await one(
    pool,
    "UPDATE documents SET expires_at=now() WHERE id=$1 AND order_id IN (SELECT id FROM orders WHERE business_id=$2) RETURNING id",
    [uuid.parse(req.params.id), req.user.business_id],
  );
  if (!d) throw fail(404, "Document not found");
  res.sendStatus(204);
});
async function razor(path, body) {
  if (
    !process.env.RAZORPAY_KEY_ID ||
    !process.env.RAZORPAY_KEY_SECRET ||
    !process.env.RAZORPAY_WEBHOOK_SECRET
  )
    throw fail(503, "Payment gateway not configured");
  const r = await fetch("https://api.razorpay.com/v1/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization:
        "Basic " +
        Buffer.from(
          process.env.RAZORPAY_KEY_ID + ":" + process.env.RAZORPAY_KEY_SECRET,
        ).toString("base64"),
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw fail(502, "Payment gateway unavailable");
  return r.json();
}
app.post("/api/payments/order", auth, business, owner, async (req, res) => {
  const { plan } = z.object({ plan: short }).parse(req.body);
  const p = await one(
    pool,
    "SELECT * FROM plans WHERE id=$1 AND enabled AND amount>0",
    [plan],
  );
  if (!p) throw fail(400, "Invalid paid plan");
  const sub = await one(
    pool,
    "SELECT * FROM subscriptions WHERE business_id=$1 ORDER BY created_at DESC LIMIT 1",
    [req.user.business_id],
  );
  if (sub?.plan_id === "lifetime")
    throw fail(409, "Lifetime subscription already active");
  const r = await razor("orders", {
    amount: p.amount,
    currency: "INR",
    receipt: randomUUID(),
  });
  await pool.query(
    "INSERT INTO payments(gateway_order,business_id,plan_id,amount,days,page_limit) VALUES($1,$2,$3,$4,$5,$6)",
    [r.id, req.user.business_id, p.id, p.amount, p.days, p.page_limit],
  );
  res.json({
    key: process.env.RAZORPAY_KEY_ID,
    order_id: r.id,
    amount: p.amount,
    currency: "INR",
  });
});
app.post("/api/payments/verify", auth, business, owner, async (req, res) => {
  const d = z
    .object({
      razorpay_order_id: short,
      razorpay_payment_id: short,
      razorpay_signature: short,
    })
    .parse(req.body);
  const p = await one(
    pool,
    "SELECT * FROM payments WHERE gateway_order=$1 AND business_id=$2",
    [d.razorpay_order_id, req.user.business_id],
  );
  if (
    !p ||
    !signatureValid(
      d.razorpay_order_id + "|" + d.razorpay_payment_id,
      process.env.RAZORPAY_KEY_SECRET,
      d.razorpay_signature,
    )
  )
    throw fail(400, "Invalid payment signature");
  const r = await razor(
    "payments/" + encodeURIComponent(d.razorpay_payment_id),
  );
  if (
    r.order_id !== p.gateway_order ||
    r.amount !== p.amount ||
    r.status !== "captured" ||
    r.currency !== "INR"
  )
    throw fail(409, "Payment not captured yet");
  await applyPayment(r);
  res.json({ status: "captured" });
});
app.get("/api/admin", auth, admin, async (req, res) => {
  res.json({
    businesses: (
      await pool.query(
        "SELECT b.*,s.plan_id,s.expires_at,s.used_pages FROM businesses b LEFT JOIN LATERAL (SELECT * FROM subscriptions WHERE business_id=b.id ORDER BY created_at DESC LIMIT 1)s ON true ORDER BY b.created_at DESC LIMIT 500",
      )
    ).rows,
    plans: (await pool.query("SELECT * FROM plans ORDER BY amount")).rows,
    stats: await one(
      pool,
      "SELECT (SELECT count(*) FROM orders) AS orders,(SELECT coalesce(sum(amount),0) FROM payments WHERE status='captured') AS revenue,(SELECT coalesce(sum(size),0) FROM documents WHERE deleted_at IS NULL) AS storage",
    ),
    audit: (
      await pool.query("SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100")
    ).rows,
  });
});
app.patch("/api/admin/business/:id", auth, admin, async (req, res) => {
  const id = uuid.parse(req.params.id),
    { suspended } = z.object({ suspended: z.boolean() }).parse(req.body);
  await transaction(async (c) => {
    if (
      !(await one(
        c,
        "UPDATE businesses SET suspended=$2 WHERE id=$1 RETURNING id",
        [id, suspended],
      ))
    )
      throw fail(404, "Business not found");
    await audit(c, req.user.id, id, "business.suspension", { suspended });
  });
  res.sendStatus(204);
});
app.patch("/api/admin/plans/:id", auth, admin, async (req, res) => {
  const d = z
    .object({
      name: short.min(1),
      amount: money,
      days: z.number().int().positive().nullable(),
      page_limit: z.number().int().positive().nullable(),
      enabled: z.boolean(),
    })
    .parse(req.body);
  await transaction(async (c) => {
    if (
      !(await one(
        c,
        "UPDATE plans SET name=$2,amount=$3,days=$4,page_limit=$5,enabled=$6 WHERE id=$1 RETURNING id",
        [req.params.id, d.name, d.amount, d.days, d.page_limit, d.enabled],
      ))
    )
      throw fail(404, "Plan not found");
    await audit(c, req.user.id, null, "plan.updated", { id: req.params.id });
  });
  res.sendStatus(204);
});
app.use("/api", (req, res) =>
  res.status(404).json({ error: "Route not found" }),
);
app.use(express.static(resolve("dist")));
app.get(/.*/, (_, res) => res.sendFile(resolve("dist/index.html")));
app.use((e, req, res, next) => {
  const status =
    e.status ||
    (e instanceof z.ZodError ||
    e instanceof multer.MulterError ||
    e instanceof SyntaxError
      ? 400
      : e.code === "23505"
        ? 409
        : 500);
  if (status === 500)
    console.error(
      JSON.stringify({
        level: "error",
        code: e.code || "internal",
        message: "Request failed",
      }),
    );
  res
    .status(status)
    .json({
      error:
        status === 500
          ? "Unexpected error"
          : e instanceof SyntaxError
            ? "Invalid JSON"
            : e instanceof z.ZodError
              ? "Invalid input"
              : e.code === "23505"
                ? "Already registered"
                : e.message,
    });
});
let cleaning = false;
async function cleanup() {
  if (cleaning) return;
  cleaning = true;
  try {
    const expired = (
      await pool.query(
        "SELECT id,storage_key FROM documents WHERE deleted_at IS NULL AND expires_at<=now() LIMIT 100",
      )
    ).rows;
    for (const d of expired) {
      try {
        await storage.remove(d.storage_key);
        await pool.query("UPDATE documents SET deleted_at=now() WHERE id=$1", [
          d.id,
        ]);
      } catch {
        console.error("Retention deletion failed; will retry");
      }
    }
    await pool.query("DELETE FROM sessions WHERE expires_at<=now()");
    await pool.query("DELETE FROM resets WHERE expires_at<=now()");
  } catch {
    console.error("Retention worker failed");
  } finally {
    cleaning = false;
  }
}
setInterval(cleanup, 60000).unref();
const port = Number(process.env.PORT || 3000);
app.listen(port, () => {
  console.log(JSON.stringify({ event: "listening", port }));
  cleanup();
});

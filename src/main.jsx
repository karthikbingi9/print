import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Printer,
  QrCode,
  ArrowUpRight,
  Upload,
  Shield,
  Layers,
  Sun,
  Moon,
  CheckCircle,
  FileText,
  RefreshCw,
  Trash2,
  LogOut,
  Copy,
} from "lucide-react";
import { quote, summarize } from "../server/pricing.js";
import "./style.css";
const rupees = (n) => "₹" + (Number(n || 0) / 100).toFixed(2);
const api = async (path, method = "GET", body) => {
  const r = await fetch("/api" + path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) {
    const d = await r.json().catch(() => ({}));
    throw Error(d.error || "Request failed");
  }
  return r.status === 204 ? null : r.json();
};
const go = (path) => location.assign(path);
const defaults = {
  mode: "bw",
  copies: 1,
  range: "all",
  duplex: false,
  paper: "A4",
  orientation: "portrait",
};
function usePoll(fn, ms = 5000, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    let live = true,
      running = false,
      timer;
    async function run() {
      if (!live || running || document.hidden) return;
      clearTimeout(timer);
      running = true;
      try {
        await fn(() => live);
      } finally {
        running = false;
        if (live) timer = setTimeout(run, ms);
      }
    }
    document.addEventListener("visibilitychange", run);
    run();
    return () => {
      live = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", run);
    };
  }, [enabled, ms, fn]);
}
function estimate(doc, shop) {
  try {
    return quote(doc.settings, doc.pages, shop);
  } catch (e) {
    return { error: e.message };
  }
}
function ErrorText({ error }) {
  return error ? (
    <p className="error" role="alert">
      {error}
    </p>
  ) : null;
}
function App() {
  const [theme, setTheme] = useState(
      localStorage.getItem("pf_theme") || "light",
    ),
    [me, setMe] = useState(null);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("pf_theme", theme);
  }, [theme]);
  useEffect(() => {
    api("/me")
      .then(setMe)
      .catch(() => {});
  }, []);
  const path = location.pathname;
  return (
    <>
      <header>
        <a className="brand" href="/">
          <span className="logo">
            <Printer size={22} />
          </span>
          PrintFlow.
        </a>
        <nav>
          <a href="/features">Features</a>
          <a href="/how-it-works">How it works</a>
          <a href="/pricing">Pricing</a>
          <a
            href={
              me ? (me.role === "admin" ? "/admin" : "/dashboard") : "/login"
            }
          >
            {me ? "Dashboard" : "Sign in"}
          </a>
        </nav>
        <button
          className="icon"
          aria-label="Toggle theme"
          onClick={() => setTheme(theme === "light" ? "dark" : "light")}
        >
          {theme === "light" ? <Moon size={19} /> : <Sun size={19} />}
        </button>
      </header>
      <main>
        {path.startsWith("/shop/") ? (
          <Customer slug={path.split("/")[2]} />
        ) : path === "/track" ? (
          <Tracking />
        ) : ["/login", "/register", "/forgot", "/reset"].includes(path) ? (
          <AuthPage path={path} />
        ) : path === "/dashboard" ? (
          <Dashboard />
        ) : path === "/admin" ? (
          <Admin />
        ) : path === "/pricing" ? (
          <Pricing />
        ) : path === "/" ? (
          <Landing />
        ) : (
          <Info path={path} />
        )}
      </main>
      <footer>
        <a className="brand" href="/">
          PrintFlow.
        </a>
        <div>
          <a href="/for-businesses">Businesses</a>
          <a href="/faq">FAQ</a>
          <a href="/contact">Contact</a>
          <a href="/privacy">Privacy</a>
          <a href="/terms">Terms</a>
        </div>
        <span>Built for staffed print counters.</span>
      </footer>
    </>
  );
}
function Landing() {
  return (
    <>
      <section className="hero">
        <div>
          <span className="eyebrow">THE CONNECTED PRINT COUNTER</span>
          <h1>
            Scan. Send.
            <br />
            <span className="accent">Print with ease.</span>
          </h1>
          <p>
            One QR code connects your customers to your print queue. No apps, no
            messaging clutter. Just documents, ready for your team.
          </p>
          <div className="actions">
            <a className="button" href="/register">
              Start free trial <ArrowUpRight size={18} />
            </a>
            <a className="button secondary" href="/how-it-works">
              Explore workflow
            </a>
          </div>
          <small>10 printed pages free · No customer account required</small>
        </div>
        <div className="glass hero-visual">
          <div className="spread">
            <span className="logo">
              <QrCode />
            </span>
            <span className="pill">Workflow preview</span>
          </div>
          <h2>From phone to counter.</h2>
          {[
            [
              Upload,
              "1. Send your files",
              "PDF or image · Choose print options",
            ],
            [
              Layers,
              "2. Review the queue",
              "Staff confirm documents and settings",
            ],
            [CheckCircle, "3. Ready to collect", "Pay directly at the shop"],
          ].map(([Icon, t, d]) => (
            <div className="glass mini" key={t}>
              <Icon />
              <div>
                <strong>{t}</strong>
                <p>{d}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
      <section>
        <span className="eyebrow">DESIGNED FOR REAL COUNTERS</span>
        <h2>Everything in one flow.</h2>
        <div className="grid three">
          {[
            [QrCode, "Your permanent QR", "A unique link for your business."],
            [
              Shield,
              "Private by design",
              "Authenticated access and expiring working copies.",
            ],
            [
              Printer,
              "Your printer, your rules",
              "Review each job before opening the print dialogue.",
            ],
          ].map(([Icon, t, d]) => (
            <article className="glass" key={t}>
              <Icon className="accent" />
              <h3>{t}</h3>
              <p>{d}</p>
            </article>
          ))}
        </div>
      </section>
      <Pricing />
    </>
  );
}
function Pricing() {
  const [plans, setPlans] = useState([]),
    [error, setError] = useState("");
  useEffect(() => {
    api("/plans")
      .then(setPlans)
      .catch((e) => setError(e.message));
  }, []);
  return (
    <section>
      <span className="eyebrow">SIMPLE SUBSCRIPTIONS</span>
      <h2>Pricing for your business.</h2>
      <p>
        Customers pay your shop directly. Subscriptions cover platform access
        only.
      </p>
      <ErrorText error={error} />
      <div className="grid four">
        {plans.map((p) => (
          <article className="glass stat" key={p.id}>
            <h3>{p.name}</h3>
            <strong>{rupees(p.amount)}</strong>
            <p>
              {p.page_limit
                ? p.page_limit + " printed pages"
                : p.days
                  ? p.days + " days"
                  : "Lifetime access"}
            </p>
            <a className="button secondary" href="/register">
              Get started
            </a>
          </article>
        ))}
      </div>
    </section>
  );
}
const info = {
  "/features": [
    "Built for print shops",
    "Upload PDFs and images, configure individual settings, monitor the queue and review files. Your business sets its rates and handles collection.",
  ],
  "/how-it-works": [
    "From QR to collection",
    "1. Register and display your QR. 2. Customers scan, upload and select settings. 3. Review each order. 4. Open the file, print, collect payment and update status.",
  ],
  "/for-businesses": [
    "Your counter, connected",
    "For print shops, cyber cafés and staffed print desks. Organize requests in one queue.",
  ],
  "/faq": [
    "Frequently asked questions",
    "No customer app is required. PDF, JPG, JPEG and PNG are supported. Staff control printing. Customers pay the shop directly. Working copies expire automatically.",
  ],
  "/contact": [
    "Contact and support",
    "For orders, contact the shop shown on your upload page. For platform support, contact the deployment operator.",
  ],
  "/privacy": [
    "Privacy notice — draft",
    "Documents, customer details and preferences are processed to fulfill orders. Shop access is restricted and working copies expire. The deployment operator must publish its identity, retention policy and contact details before launch.",
  ],
  "/terms": [
    "Terms — draft",
    "Submit only files you are authorized to print. Shops control fulfillment and customer payments. The deployment operator must publish binding commercial terms and refund policies before launch.",
  ],
};
function Info({ path }) {
  const d = info[path] || [
    "Page not found",
    "The requested page is unavailable.",
  ];
  return (
    <section className="glass narrow">
      <span className="eyebrow">PRINTFLOW</span>
      <h1 className="small-title">{d[0]}</h1>
      <p>{d[1]}</p>
      <a className="button" href="/">
        Back home
      </a>
    </section>
  );
}
function AuthPage({ path }) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const d = Object.fromEntries(new FormData(e.currentTarget));
      if (path === "/reset") d.token = location.hash.slice(1);
      const r = await api(path, "POST", d);
      if (path === "/forgot") setMessage(r.message);
      else if (path === "/reset") go("/login");
      else go(r.role === "admin" ? "/admin" : "/dashboard");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="glass narrow">
      <span className="eyebrow">BUSINESS ACCOUNT</span>
      <h1 className="small-title">
        {
          {
            "/register": "Create your shop",
            "/login": "Welcome back",
            "/forgot": "Reset your password",
            "/reset": "Choose a new password",
          }[path]
        }
      </h1>
      <form onSubmit={submit}>
        {path === "/register" && (
          <>
            <label>
              Business name
              <input name="name" required maxLength={200} />
            </label>
            <label>
              Address
              <input name="address" required maxLength={200} />
            </label>
            <label>
              Phone
              <input name="phone" required maxLength={200} />
            </label>
          </>
        )}
        {path !== "/reset" && (
          <label>
            Email
            <input name="email" type="email" required autoComplete="email" />
          </label>
        )}
        {path !== "/forgot" && (
          <label>
            Password
            <input
              name="password"
              type="password"
              required
              minLength={path === "/login" ? 1 : 12}
              maxLength={128}
              autoComplete={
                path === "/login" ? "current-password" : "new-password"
              }
            />
          </label>
        )}
        <ErrorText error={error} />
        {message && <p role="status">{message}</p>}
        <button disabled={busy}>
          {busy
            ? "Please wait…"
            : path === "/login"
              ? "Sign in"
              : path === "/register"
                ? "Create account"
                : "Submit"}
        </button>
      </form>
      <div className="actions">
        <a href="/login">Sign in</a>
        <a href="/register">Register</a>
        <a href="/forgot">Forgot password?</a>
      </div>
    </section>
  );
}
function Customer({ slug }) {
  const [shop, setShop] = useState(null),
    [docs, setDocs] = useState([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [progress, setProgress] = useState(null),
    [loading, setLoading] = useState(false);
  const input = useRef(),
    previews = useRef(new Set());
  useEffect(() => {
    api("/shop/" + slug)
      .then(setShop)
      .catch((e) => setError(e.message));
    return () => previews.current.forEach(URL.revokeObjectURL);
  }, [slug]);
  async function add(files) {
    setError("");
    setLoading(true);
    const fresh = [];
    try {
      for (const f of [...files]) {
        if (docs.length + fresh.length >= 5)
          throw Error("Maximum five documents");
        if (
          f.size > 10 * 1024 * 1024 ||
          !["application/pdf", "image/jpeg", "image/png"].includes(f.type)
        )
          throw Error("Only PDF, JPG and PNG up to 10 MB each");
        let pages = 1;
        if (f.type === "application/pdf")
          pages = (
            await (
              await import("pdf-lib")
            ).PDFDocument.load(await f.arrayBuffer())
          ).getPageCount();
        const url = URL.createObjectURL(f);
        previews.current.add(url);
        fresh.push({
          id: crypto.randomUUID(),
          file: f,
          pages,
          url,
          settings: { ...defaults },
        });
      }
      setDocs((old) => [...old, ...fresh]);
    } catch (e) {
      fresh.forEach((d) => {
        URL.revokeObjectURL(d.url);
        previews.current.delete(d.url);
      });
      setError(e.message);
    } finally {
      setLoading(false);
      if (input.current) input.current.value = "";
    }
  }
  const change = (id, key, value) =>
    setDocs((a) =>
      a.map((d) =>
        d.id === id ? { ...d, settings: { ...d.settings, [key]: value } } : d,
      ),
    );
  const items = docs.map((d) => estimate(d, shop));
  let summary,
    problem = items.find((item) => item.error)?.error;
  if (!problem) {
    try {
      summary = summarize(items);
    } catch (e) {
      problem = e.message;
    }
  }
  const valid = !!summary;
  function submit(e) {
    e.preventDefault();
    if (busy || loading || !valid || !docs.length) return;
    setBusy(true);
    setError("");
    setProgress(0);
    const data = new FormData(e.currentTarget),
      body = new FormData();
    docs.forEach((d) => body.append("files", d.file));
    body.append(
      "order",
      JSON.stringify({
        customer: data.get("customer"),
        contact: data.get("contact"),
        instructions: data.get("instructions"),
        settings: docs.map((d) => d.settings),
      }),
    );
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/shop/" + slug + "/orders");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable)
        setProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      setBusy(false);
      try {
        const r = JSON.parse(xhr.responseText);
        if (xhr.status !== 201) throw Error(r.error || "Submission failed");
        go("/track#" + r.tracking);
      } catch (e) {
        setError(e.message);
      }
    };
    xhr.onerror = () => {
      setBusy(false);
      setError("Connection failed. Check with the shop before retrying.");
    };
    xhr.send(body);
  }
  if (!shop)
    return (
      <section className="glass narrow">
        <h2>{error ? "Shop unavailable" : "Loading shop…"}</h2>
        <ErrorText error={error} />
      </section>
    );
  return (
    <section>
      <span className="eyebrow">CHECK THE SHOP NAME BEFORE UPLOADING</span>
      <h1 className="small-title">{shop.name}</h1>
      <p>
        {shop.address} · {shop.phone}
      </p>
      <div className="grid checkout">
        <div>
          <div
            className="glass drop"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (!loading && !busy) add(e.dataTransfer.files);
            }}
          >
            <Upload size={36} />
            <h3>Drop your documents here</h3>
            <p>PDF, JPG or PNG · 10 MB per file · up to 5 files</p>
            <input
              ref={input}
              type="file"
              multiple
              accept=".pdf,.jpg,.jpeg,.png"
              aria-label="Select documents"
              onChange={(e) => add(e.target.files)}
              disabled={loading || busy}
            />
          </div>
          {docs.map((d, i) => (
            <article className="glass" key={d.id}>
              <div className="spread">
                <div>
                  <strong>{d.file.name}</strong>
                  <p>
                    {d.pages} pages · {(d.file.size / 1024).toFixed(0)} KB
                  </p>
                </div>
                <button
                  className="icon"
                  aria-label={"Remove " + d.file.name}
                  disabled={busy}
                  onClick={() => {
                    URL.revokeObjectURL(d.url);
                    previews.current.delete(d.url);
                    setDocs((a) => a.filter((x) => x.id !== d.id));
                  }}
                >
                  <Trash2 size={18} />
                </button>
              </div>
              {d.file.type.startsWith("image/") && (
                <img className="preview" src={d.url} alt="Document preview" />
              )}
              <a href={d.url} target="_blank" rel="noreferrer">
                Open preview <ArrowUpRight size={14} />
              </a>
              <p aria-live="polite">
                {items[i].error ||
                  items[i].pages +
                    " printed pages · " +
                    rupees(items[i].amount)}
              </p>
              <fieldset disabled={busy} className="grid two">
                <label>
                  Print mode
                  <select
                    value={d.settings.mode}
                    onChange={(e) => change(d.id, "mode", e.target.value)}
                  >
                    <option value="bw">Black & white</option>
                    <option value="colour">Colour</option>
                  </select>
                </label>
                <label>
                  Copies
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={d.settings.copies}
                    onChange={(e) =>
                      change(d.id, "copies", Number(e.target.value))
                    }
                  />
                </label>
                <label>
                  Pages
                  <input
                    maxLength={500}
                    placeholder="all or 1-3,5"
                    value={d.settings.range}
                    onChange={(e) => change(d.id, "range", e.target.value)}
                  />
                </label>
                <label>
                  Paper
                  <select value="A4" disabled>
                    <option>A4</option>
                  </select>
                </label>
                <label>
                  Orientation
                  <select
                    value={d.settings.orientation}
                    onChange={(e) =>
                      change(d.id, "orientation", e.target.value)
                    }
                  >
                    <option>portrait</option>
                    <option>landscape</option>
                  </select>
                </label>
                <label>
                  Sides
                  <select
                    value={d.settings.duplex ? "double" : "single"}
                    onChange={(e) =>
                      change(d.id, "duplex", e.target.value === "double")
                    }
                  >
                    <option value="single">Single-sided</option>
                    <option value="double">Double-sided</option>
                  </select>
                </label>
              </fieldset>
            </article>
          ))}
        </div>
        <form className="glass summary" onSubmit={submit}>
          <h2>Order summary</h2>
          <p>
            {docs.length} documents · B&W {rupees(shop.bw)}/page · Colour{" "}
            {rupees(shop.colour)}/page
          </p>
          <label>
            Your name
            <input name="customer" required maxLength={200} />
          </label>
          <label>
            Contact (optional)
            <input name="contact" maxLength={200} />
          </label>
          <label>
            Special instructions
            <textarea name="instructions" maxLength={1000} />
          </label>
          <div className="spread">
            <span>Estimated total</span>
            <strong className="total">
              {valid ? rupees(summary.estimated) : "Invalid settings"}
            </strong>
          </div>
          <ErrorText error={problem} />
          {valid && (
            <p aria-live="polite">
              {summary.pages} printed pages including copies
            </p>
          )}
          <p>Pay the shop directly. Staff confirm final price and settings.</p>
          <ErrorText error={error} />
          {progress !== null && (
            <progress aria-label="Upload progress" max="100" value={progress} />
          )}
          <button disabled={busy || loading || !docs.length || !valid}>
            {busy
              ? progress === 100
                ? "Validating files…"
                : "Uploading…"
              : "Send print request"}
          </button>
        </form>
      </div>
    </section>
  );
}
function Tracking() {
  const t = location.hash.slice(1),
    [data, setData] = useState(null),
    [error, setError] = useState("");
  usePoll(
    React.useCallback(
      (live) =>
        api("/track", "POST", { tracking: t })
          .then((d) => {
            if (live()) {
              setData(d);
              setError("");
            }
          })
          .catch((e) => {
            if (live()) setError(e.message);
          }),
      [t],
    ),
    5000,
    !["Cancelled", "Completed"].includes(data?.status) && !!t,
  );
  if (!t) return <p>Open the private link supplied after upload.</p>;
  return (
    <section className="glass narrow">
      <span className="eyebrow">ORDER TRACKING</span>
      <h1 className="small-title">
        {data ? "Request received" : "Track your request"}
      </h1>
      <ErrorText error={error} />
      {data && (
        <>
          <span className="pill">{data.status}</span>
          <h2>{data.shop}</h2>
          <p>Order ID: {data.id}</p>
          <p>
            {data.pages} printed pages ·{" "}
            {rupees(data.final_amount ?? data.estimated)}
          </p>
          {data.reason && <p>{data.reason}</p>}
          <p>Keep this private tracking link. Pay directly at the shop.</p>
          <button
            className="secondary"
            onClick={() =>
              navigator.clipboard
                .writeText(location.href)
                .catch((e) => setError(e.message))
            }
          >
            <Copy size={16} /> Copy tracking link
          </button>
        </>
      )}
    </section>
  );
}
const nextStatus = {
  Pending: "Accepted",
  Accepted: "Printing",
  Printing: "Ready for Collection",
  "Ready for Collection": "Completed",
};
function Dashboard() {
  const [business, setBusiness] = useState(null),
    [data, setData] = useState({ orders: [], stats: [] }),
    [plans, setPlans] = useState([]),
    [error, setError] = useState(""),
    [query, setQuery] = useState(""),
    [filter, setFilter] = useState("All"),
    [tab, setTab] = useState("Queue"),
    [busy, setBusy] = useState(false);
  const [offset, setOffset] = useState(0),
    [search, setSearch] = useState(""),
    [stale, setStale] = useState(false),
    [revision, refresh] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(query.trim());
      setOffset(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);
  const load = async () => {
    const [b, p] = await Promise.all([api("/business"), api("/plans")]);
    setBusiness(b);
    setPlans(p);
  };
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, []);
  const poll = React.useCallback(
    async (live) => {
      try {
        const result = await api(
          "/orders?" +
            new URLSearchParams({ q: search, status: filter, offset }),
        );
        if (live()) {
          setData(result);
          setStale(false);
        }
      } catch {
        if (live()) setStale(true);
      }
    },
    [offset, search, filter, revision],
  );
  usePoll(poll, 5000, !!business && tab === "Queue" && !busy);
  async function action(fn) {
    setError("");
    setBusy(true);
    try {
      await fn();
      refresh((n) => n + 1);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function checkout(plan) {
    await action(async () => {
      const p = await api("/payments/order", "POST", { plan });
      if (!window.Razorpay)
        await new Promise((ok, no) => {
          const s = document.createElement("script");
          s.src = "https://checkout.razorpay.com/v1/checkout.js";
          s.onload = ok;
          s.onerror = () => no(Error("Checkout could not load"));
          document.head.append(s);
        });
      new window.Razorpay({
        key: p.key,
        amount: p.amount,
        currency: p.currency,
        order_id: p.order_id,
        name: "PrintFlow",
        handler: async (d) => {
          try {
            await api("/payments/verify", "POST", d);
            await load();
          } catch (e) {
            setError(e.message);
          }
        },
      }).open();
    });
  }
  if (!business)
    return (
      <section className="glass narrow">
        <h2>Business dashboard</h2>
        <ErrorText error={error} />
        <a href="/login">Sign in</a>
      </section>
    );
  const { shop, subscription } = business;
  const url = location.origin + "/shop/" + shop.slug;
  const orders = data.orders;
  return (
    <section>
      <div className="spread">
        <div>
          <span className="eyebrow">BUSINESS WORKSPACE</span>
          <h1 className="small-title">{shop.name}</h1>
          <p>Live queue · refreshes every five seconds</p>
        </div>
        <button
          className="secondary"
          onClick={() =>
            api("/logout", "POST")
              .then(() => go("/"))
              .catch((e) => setError(e.message))
          }
        >
          <LogOut size={17} /> Sign out
        </button>
      </div>
      <ErrorText error={error} />
      <div className="grid four">
        {[
          ["Requests", data.stats.reduce((s, o) => s + o.count, 0)],
          [
            "Pending",
            data.stats.find((s) => s.status === "Pending")?.count || 0,
          ],
          [
            "Completed pages",
            data.stats.find((s) => s.status === "Completed")?.pages || 0,
          ],
          [
            "Recorded payments",
            rupees(data.stats.reduce((s, o) => s + Number(o.paid), 0)),
          ],
        ].map(([t, n]) => (
          <article className="glass stat" key={t}>
            <span>{t}</span>
            <strong>{n}</strong>
          </article>
        ))}
      </div>
      <div className="tabs">
        {["Queue", "QR code", "Settings", "Subscription"].map((t) => (
          <button
            className={tab === t ? "" : "secondary"}
            key={t}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === "Queue" && (
        <>
          <div className="spread filters">
            <input
              aria-label="Search orders"
              maxLength={200}
              placeholder="Name, phone, file or ID"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <select
              aria-label="Filter status"
              value={filter}
              onChange={(e) => {
                setOffset(0);
                setFilter(e.target.value);
              }}
            >
              {[
                "All",
                "Pending",
                "Accepted",
                "Printing",
                "Ready for Collection",
                "Completed",
                "Cancelled",
              ].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <button
              className="icon"
              aria-label="Refresh"
              onClick={() => action(async () => {})}
            >
              <RefreshCw size={18} />
            </button>
          </div>
          {stale && (
            <p role="alert">
              Queue refresh failed. Showing previous results. Retrying
              automatically.
            </p>
          )}
          <div className="spread">
            <button
              disabled={!offset || busy}
              onClick={() => setOffset(offset - 50)}
            >
              Previous
            </button>
            <span aria-live="polite">
              Page {offset / 50 + 1} · {orders.length} orders
            </span>
            <button
              disabled={!data.hasMore || busy}
              onClick={() => setOffset(offset + 50)}
            >
              Next
            </button>
          </div>
          {!orders.length && !stale && (
            <article className="glass">
              <h3>No matching requests</h3>
              <p>
                {search || filter !== "All"
                  ? "Try a different search or status."
                  : "Share your QR code to receive orders."}
              </p>
            </article>
          )}
          {orders.map((o) => (
            <article className="glass" key={o.id}>
              <div className="spread">
                <div>
                  <h3>{o.customer}</h3>
                  <small>
                    {o.id} · {new Date(o.created_at).toLocaleString()}
                  </small>
                </div>
                <span className="pill">{o.status}</span>
              </div>
              <p>
                {o.pages} pages · Estimated {rupees(o.estimated)} · Contact{" "}
                {o.contact || "—"}
              </p>
              {o.reason && <p>Cancelled: {o.reason}</p>}
              {o.instructions && <p>Instructions: {o.instructions}</p>}
              {o.documents.map((d) => (
                <div className="file-row" key={d.id}>
                  <FileText size={19} />
                  <div>
                    <strong>{d.name}</strong>
                    <p>
                      {d.page_count} pages · {d.settings.mode} ·{" "}
                      {d.settings.copies} copies · {d.settings.range} ·{" "}
                      {d.settings.paper} · {d.settings.orientation} ·{" "}
                      {d.settings.duplex ? "duplex" : "single"}
                    </p>
                  </div>
                  {d.available ? (
                    <div className="actions">
                      <a
                        href={"/api/documents/" + d.id}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Open / print
                      </a>
                      <a href={"/api/documents/" + d.id + "?download=1"}>
                        Download
                      </a>
                      <button
                        className="icon"
                        disabled={busy}
                        aria-label="Delete document"
                        onClick={() => {
                          if (confirm("Delete working file?"))
                            action(() => api("/documents/" + d.id, "DELETE"));
                        }}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  ) : (
                    <small>Expired</small>
                  )}
                </div>
              ))}
              <form
                className="actions"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  action(() =>
                    api("/orders/" + o.id, "PATCH", {
                      final_amount: Math.round(Number(f.get("final")) * 100),
                      paid: Math.round(Number(f.get("paid")) * 100),
                    }),
                  );
                }}
              >
                <label>
                  Final charge (₹)
                  <input
                    name="final"
                    required
                    type="number"
                    step=".01"
                    min="0"
                    defaultValue={(o.final_amount ?? o.estimated) / 100}
                  />
                </label>
                <label>
                  Received (₹)
                  <input
                    name="paid"
                    required
                    type="number"
                    step=".01"
                    min="0"
                    defaultValue={o.paid / 100}
                  />
                </label>
                <button className="secondary" disabled={busy}>
                  Save amount
                </button>
              </form>
              <div className="actions">
                {nextStatus[o.status] && (
                  <>
                    <button
                      disabled={busy}
                      onClick={() =>
                        action(() =>
                          api("/orders/" + o.id, "PATCH", {
                            status: nextStatus[o.status],
                          }),
                        )
                      }
                    >
                      {nextStatus[o.status]}
                    </button>
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() => {
                        const reason = prompt("Cancellation reason");
                        if (reason?.trim())
                          action(() =>
                            api("/orders/" + o.id, "PATCH", {
                              status: "Cancelled",
                              reason,
                            }),
                          );
                      }}
                    >
                      Cancel
                    </button>
                  </>
                )}
              </div>
            </article>
          ))}
        </>
      )}
      {tab === "QR code" && (
        <article className="glass qr-poster">
          <h2>{shop.name}</h2>
          <img
            src={"/api/business/qr/png?v=" + shop.slug}
            alt="Scan this QR to upload documents"
          />
          <p>Scan to send documents to our print counter.</p>
          <a href={url}>{url}</a>
          <div className="actions no-print">
            <a
              className="button secondary"
              download="printflow-qr.png"
              href="/api/business/qr/png"
            >
              PNG
            </a>
            <a
              className="button secondary"
              download="printflow-qr.svg"
              href="/api/business/qr/svg"
            >
              SVG
            </a>
            <button onClick={() => window.print()}>Print poster</button>
            <button
              className="secondary"
              onClick={() =>
                navigator.clipboard
                  .writeText(url)
                  .catch((e) => setError(e.message))
              }
            >
              Copy link
            </button>
            <button
              className="secondary"
              disabled={busy}
              onClick={() => {
                if (confirm("Old QR codes will stop working. Continue?"))
                  action(() => api("/business/rotate-qr", "POST"));
              }}
            >
              Regenerate
            </button>
          </div>
        </article>
      )}
      {tab === "Settings" && (
        <form
          className="glass narrow"
          onSubmit={(e) => {
            e.preventDefault();
            const d = Object.fromEntries(new FormData(e.currentTarget));
            action(() =>
              api("/business", "PATCH", {
                ...d,
                bw: Math.round(Number(d.bw) * 100),
                colour: Math.round(Number(d.colour) * 100),
              }),
            );
          }}
        >
          <h2>Business profile</h2>
          <label>
            Name
            <input name="name" defaultValue={shop.name} required />
          </label>
          <label>
            Address
            <input name="address" defaultValue={shop.address} />
          </label>
          <label>
            Phone
            <input name="phone" defaultValue={shop.phone} />
          </label>
          <label>
            B&W per page (₹)
            <input
              name="bw"
              type="number"
              step=".01"
              min="0"
              defaultValue={shop.bw / 100}
              required
            />
          </label>
          <label>
            Colour per page (₹)
            <input
              name="colour"
              type="number"
              step=".01"
              min="0"
              defaultValue={shop.colour / 100}
              required
            />
          </label>
          <button disabled={busy}>Save changes</button>
        </form>
      )}
      {tab === "Subscription" && (
        <>
          <article className="glass">
            <h2>Current plan: {subscription.plan_id}</h2>
            <p>
              {subscription.page_limit != null
                ? subscription.used_pages +
                  " / " +
                  subscription.page_limit +
                  " reserved pages"
                : subscription.expires_at
                  ? "Expires " +
                    new Date(subscription.expires_at).toLocaleString()
                  : "No expiry"}
            </p>
          </article>
          <div className="grid three">
            {plans
              .filter((p) => p.amount > 0)
              .map((p) => (
                <article className="glass" key={p.id}>
                  <h3>{p.name}</h3>
                  <h2>{rupees(p.amount)}</h2>
                  <button
                    disabled={busy || subscription.plan_id === "lifetime"}
                    onClick={() => checkout(p.id)}
                  >
                    Purchase plan
                  </button>
                </article>
              ))}
          </div>
          <article className="glass">
            <h3>Payment history</h3>
            {business.payments.map((p) => (
              <p key={p.gateway_order}>
                {new Date(p.created_at).toLocaleDateString()} ·{" "}
                {rupees(p.amount)} · {p.status} ·{" "}
                {p.gateway_payment || p.gateway_order}
              </p>
            ))}
            <h3>Subscription history</h3>
            {business.history.map((p) => (
              <p key={p.id}>
                {p.plan_id} · {new Date(p.created_at).toLocaleDateString()}
              </p>
            ))}
          </article>
        </>
      )}
    </section>
  );
}
function Admin() {
  const [d, setD] = useState(null),
    [error, setError] = useState("");
  async function load() {
    try {
      setD(await api("/admin"));
    } catch (e) {
      setError(e.message);
    }
  }
  useEffect(() => {
    load();
  }, []);
  async function act(path, body) {
    try {
      await api(path, "PATCH", body);
      await load();
    } catch (e) {
      setError(e.message);
    }
  }
  return (
    <section>
      <div className="spread">
        <h1 className="small-title">Platform administration</h1>
        <button
          onClick={() =>
            api("/logout", "POST")
              .then(() => go("/"))
              .catch((e) => setError(e.message))
          }
        >
          Sign out
        </button>
      </div>
      <ErrorText error={error} />
      {d && (
        <>
          <div className="grid three">
            {[
              ["Orders", d.stats.orders],
              ["Platform revenue", rupees(d.stats.revenue)],
              ["Storage bytes", d.stats.storage],
            ].map(([k, v]) => (
              <article className="glass stat" key={k}>
                <span>{k}</span>
                <strong>{v}</strong>
              </article>
            ))}
          </div>
          <h2>Businesses</h2>
          {d.businesses.map((b) => (
            <article className="glass spread" key={b.id}>
              <div>
                <h3>{b.name}</h3>
                <p>
                  {b.plan_id} · {b.suspended ? "Suspended" : "Enabled"} ·{" "}
                  {b.expires_at
                    ? new Date(b.expires_at).toLocaleDateString()
                    : "No expiry"}
                </p>
              </div>
              <button
                className="secondary"
                onClick={() =>
                  act("/admin/business/" + b.id, { suspended: !b.suspended })
                }
              >
                {b.suspended ? "Activate" : "Suspend"}
              </button>
            </article>
          ))}
          <h2>Plans</h2>
          <div className="grid two">
            {d.plans.map((p) => (
              <form
                key={p.id}
                className="glass"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  act("/admin/plans/" + p.id, {
                    name: f.get("name"),
                    amount: Math.round(Number(f.get("amount")) * 100),
                    days: f.get("days") ? Number(f.get("days")) : null,
                    page_limit: f.get("limit") ? Number(f.get("limit")) : null,
                    enabled: f.get("enabled") === "on",
                  });
                }}
              >
                <label>
                  Name
                  <input name="name" defaultValue={p.name} required />
                </label>
                <label>
                  Amount (₹)
                  <input
                    type="number"
                    min="0"
                    step=".01"
                    name="amount"
                    defaultValue={p.amount / 100}
                    required
                  />
                </label>
                <label>
                  Days
                  <input
                    type="number"
                    min="1"
                    name="days"
                    defaultValue={p.days ?? ""}
                  />
                </label>
                <label>
                  Page limit
                  <input
                    type="number"
                    min="1"
                    name="limit"
                    defaultValue={p.page_limit ?? ""}
                  />
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    name="enabled"
                    defaultChecked={p.enabled}
                  />{" "}
                  Enabled
                </label>
                <button>Save plan</button>
              </form>
            ))}
          </div>
          <h2>Audit log</h2>
          <article className="glass">
            {d.audit.map((a) => (
              <p key={a.id}>
                {new Date(a.created_at).toLocaleString()} · {a.action} ·{" "}
                {a.business_id || "Platform"}
              </p>
            ))}
          </article>
        </>
      )}
    </section>
  );
}
createRoot(document.getElementById("root")).render(<App />);

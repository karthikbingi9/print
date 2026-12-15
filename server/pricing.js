export function selectedPages(range, total) {
  if (!Number.isSafeInteger(total) || total < 1 || total > 5000)
    throw Error("Unsupported page count");
  if (typeof range !== "string" || range.length > 500)
    throw Error("Use at most 500 characters for pages");
  if (!range.trim() || range.trim().toLowerCase() === "all") return total;
  const chosen = new Set();
  for (const segment of range.split(",")) {
    const m = segment.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!m) throw Error("Invalid page range");
    const a = Number(m[1]),
      b = Number(m[2] || m[1]);
    if (a < 1 || b < a || b > total) throw Error("Page range exceeds document");
    for (let n = a; n <= b; n++) chosen.add(n);
  }
  return chosen.size;
}
export function quote(settings, total, rates) {
  const count = selectedPages(settings.range, total);
  if (
    !Number.isSafeInteger(settings.copies) ||
    settings.copies < 1 ||
    settings.copies > 100
  )
    throw Error("Invalid copies");
  if (!["bw", "colour"].includes(settings.mode))
    throw Error("Invalid print mode");
  const pages = count * settings.copies;
  const rate = settings.mode === "colour" ? rates.colour : rates.bw;
  const amount = pages * rate;
  if (
    !Number.isSafeInteger(rate) ||
    rate < 0 ||
    !Number.isSafeInteger(amount) ||
    amount > 2147483647 ||
    pages > 50000
  )
    throw Error("Order exceeds limit");
  return { pages, amount };
}

export function summarize(items) {
  const pages = items.reduce((n, item) => n + item.pages, 0);
  const estimated = items.reduce((n, item) => n + item.amount, 0);
  if (pages > 50000 || estimated > 2147483647)
    throw Error("Combined order exceeds the page or price limit");
  return { pages, estimated };
}

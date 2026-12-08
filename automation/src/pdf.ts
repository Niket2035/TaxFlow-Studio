import { promises as fs } from "node:fs";
import { PDFDocument } from "@cantoo/pdf-lib";

/** AIS/TIS PDF password: lower-case PAN followed by date of birth as ddmmyyyy. */
export function pdfPassword(pan: string, dob: string): string {
  const date = dob.trim();
  // The client form uses <input type="date">, which stores dates as YYYY-MM-DD.
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (iso) return `${pan.trim().toLowerCase()}${iso[3]}${iso[2]}${iso[1]}`;

  const digits = date.replace(/\D/g, "");
  // Also accept compact YYYYMMDD values in older/imported client records.
  if (
    /^\d{8}$/.test(digits) &&
    Number(digits.slice(0, 4)) >= 1900 &&
    Number(digits.slice(0, 4)) <= 2099
  ) {
    return `${pan.trim().toLowerCase()}${digits.slice(6, 8)}${digits.slice(4, 6)}${digits.slice(0, 4)}`;
  }
  // Otherwise retain the entered order (for example, DD/MM/YYYY).
  return `${pan.trim().toLowerCase()}${digits}`;
}

/** Rewrites the PDF without its password. The original is retained if anything fails. */
export async function unlockPdf(
  file: string,
  password: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const tmp = `${file}.unlocking`;
  try {
    const bytes = await fs.readFile(file);
    const doc = await PDFDocument.load(bytes, {
      password,
      updateMetadata: false,
    });
    const out = await doc.save();
    await fs.writeFile(tmp, out);
    await fs.rename(tmp, file);
    return { ok: true };
  } catch (e) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    const msg = e instanceof Error ? e.message.split("\n")[0] : String(e);
    return {
      ok: false,
      reason: /password incorrect/i.test(msg)
        ? "the password (PAN + date of birth) was not accepted"
        : msg,
    };
  }
}

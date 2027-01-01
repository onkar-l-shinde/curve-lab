"""PDF portfolio risk report. Every number comes from the payloads the web pages display."""
from __future__ import annotations

import datetime as dt
import io
from xml.sax.saxutils import escape

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import Image, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from backend.config import KEY, MODEL_VERSION

INK, MUTE, BLUE, RED, LINE = "#111827", "#64748B", "#1D4ED8", "#B42318", "#E2E8F0"
P = lambda n, **k: ParagraphStyle(n, fontName=k.pop("font", "Helvetica"), textColor=k.pop("color", INK), **k)
BODY, SMALL = P("b", fontSize=9, leading=13), P("s", fontSize=7.5, leading=10.5, color=MUTE)
H1, H2 = P("h1", fontSize=18, leading=22, font="Helvetica-Bold"), P("h2", fontSize=11.5, leading=15, font="Helvetica-Bold", spaceBefore=12, spaceAfter=5)
usd = lambda v, d=0: "n/a" if v is None else f"{'-' if v < 0 else ''}${abs(v):,.{d}f}"


def digits(v: float) -> int:
    """Decimals for a move in basis points: small ones must not be rounded to nothing (same rule as the web pages)."""
    a = abs(v)
    return 0 if abs(a - round(a)) < .005 or a >= 10 else 2 if a < 1 else 1


def share(v: float) -> str:
    """Part of a portfolio: a small loss must not read as 0.0% (same rule as the web pages)."""
    a = abs(v)
    return f"{v:.{1 if a >= .01 or not a else 2 if a >= .001 else 3}%}"


def _tbl(rows, widths=None, left=1):
    t = Table(rows, colWidths=widths, repeatRows=1, hAlign="LEFT")
    t.setStyle(TableStyle([("FONT", (0, 0), (-1, -1), "Helvetica", 8), ("FONT", (0, 0), (-1, 0), "Helvetica-Bold", 7.5), ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor(MUTE)),
                           ("ALIGN", (left, 0), (-1, -1), "RIGHT"), ("LINEBELOW", (0, 0), (-1, 0), .8, colors.HexColor(INK)), ("LINEBELOW", (0, 1), (-1, -1), .3, colors.HexColor(LINE)),
                           ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3), ("LEFTPADDING", (0, 0), (0, -1), 0)]))
    return t


def _chart(draw, w=7.0, h=2.3):
    fig, ax = plt.subplots(figsize=(w, h), dpi=170)
    draw(ax)
    ax.spines[["top", "right"]].set_visible(False)
    ax.spines[["left", "bottom"]].set_color("#94A3B8")
    ax.tick_params(labelsize=7, colors=MUTE)
    ax.grid(axis="y", color=LINE, lw=.6)
    ax.set_axisbelow(True)
    fig.tight_layout()
    b = io.BytesIO()
    fig.savefig(b, format="png")
    plt.close(fig)
    b.seek(0)
    return Image(b, w * inch, h * inch)


def build_pdf(bk, p: dict, r: dict, q) -> bytes:
    asof = str(bk.asof)
    out = io.BytesIO()
    doc = SimpleDocTemplate(out, pagesize=letter, leftMargin=.75 * inch, rightMargin=.75 * inch, topMargin=.8 * inch, bottomMargin=.7 * inch, title=f"Curve Lab risk report {asof}", author="Curve Lab")

    def page(c, d):
        c.saveState()
        c.setFont("Helvetica-Bold", 9); c.setFillColor(colors.HexColor(INK)); c.drawString(.75 * inch, 10.5 * inch, "CURVE LAB")
        c.setFont("Helvetica", 8); c.setFillColor(colors.HexColor(MUTE)); c.drawRightString(7.75 * inch, 10.5 * inch, f"Portfolio risk report  |  Treasury data of {asof}")
        c.setStrokeColor(colors.HexColor(LINE)); c.line(.75 * inch, 10.42 * inch, 7.75 * inch, 10.42 * inch)
        c.drawString(.75 * inch, .45 * inch, "Educational analytics, not investment advice. Hypothetical scenarios are not forecasts."); c.drawRightString(7.75 * inch, .45 * inch, f"Page {d.page}")
        c.restoreState()

    md = next(s for s in r["scenarios"] if s["key"] == "min_distance")
    par = next(s for s in r["scenarios"] if s["key"] == "parallel")
    h = r["historical"]
    s = [Paragraph("Portfolio risk report", H1), Paragraph((f"<b>{escape(q.name)}</b>. " if q.name else "") + f"Calculated {dt.datetime.now(dt.timezone.utc):%Y-%m-%d %H:%M} UTC from US Treasury par yields observed {asof}. All amounts in US dollars. Model version {MODEL_VERSION}.", SMALL), Spacer(1, 8)]
    lead = f"This portfolio is worth {usd(p['value'])}. A one-basis-point rise in all yields costs about {usd(p['dv01'], 2)} (DV01), an effective duration of {p['eff_duration']:.2f} years. "
    if par["feasible"]:
        lead += f"A parallel rise of {par['size_bp']:.{digits(par['size_bp'])}f} bp would produce the target loss of {usd(r['target_loss'])} ({share(r['target_pct'])}). "
    else:
        lead += f"No parallel move within the limits loses the target of {usd(r['target_loss'])} ({share(r['target_pct'])}); the most it loses is {usd(par['max_loss_in_limits'])}. "
    lead += f"Applied to today's holdings, {h['n_breaches']:,} of {h['n_windows']:,} historical {r['horizon']}-day windows reached that loss."
    s += [Paragraph(lead, BODY), Spacer(1, 8)]
    s.append(_tbl([["Value", "Principal", "IRR (s.a.)", "Avg maturity", "Eff. duration", "Convexity", "DV01", "1-day 99% VaR"],
                   [usd(p["value"]), usd(p["principal"]), f"{p['irr']:.3f}%", f"{p['wam']:.2f}y", f"{p['eff_duration']:.2f}", f"{p['convexity']:.1f}", usd(p["dv01"], 2), usd(p["var"]["1"]["var99"])]], [.875 * inch] * 8, 0))
    held = p["holdings"]
    long = len(held) > 50  # then the analysis comes before the full list, and shares need another decimal
    listed = lambda xs: _tbl([["Security", "Face", "Coupon", "Maturity", "Clean price", "Yield", "Value", "Duration", "DV01", "Risk share"]] +
                  [[Paragraph(escape(x["id"]), P("c", fontSize=8, leading=9)), f"{x['face']:,.0f}", f"{x['coupon']:.3f}%", x["maturity"], f"{x['clean_price']:.3f}", f"{x['ytm']:.3f}%", usd(x["value"]), f"{x['modified']:.2f}", usd(x["dv01"], 2), f"{x['risk_share']:.{2 if long else 1}%}"]
                   for x in xs], [1.05 * inch] + [.66 * inch] * 9)
    if long:
        top = sorted(held, key=lambda x: -abs(x["risk_share"]))[:20]
        s += [Paragraph("Holdings that carry the most risk", H2), Paragraph(f"The 20 largest of {len(held)}, together {sum(x['risk_share'] for x in top):.1%} of the risk. All {len(held)} are listed at the end.", BODY), Spacer(1, 4), listed(top)]
    else:
        s += [Paragraph("Holdings", H2), listed(held)]
    base = np.array(r["base_par"])

    def cv(ax):
        x = np.arange(len(KEY))
        ax.plot(x, base, color=BLUE, lw=1.8, marker="o", ms=3, label=f"Observed {asof}")
        if md["feasible"]:
            ax.plot(x, base + np.array(md["shock_bp"]) / 100, color=RED, lw=1.8, ls="--", marker="s", ms=3, label="Minimum-distance stressed curve (hypothetical)")
        ax.set_xticks(x, KEY); ax.set_ylabel("Par yield, %", fontsize=7.5, color=MUTE); ax.legend(fontsize=7, frameon=False)
    s.append(KeepTogether([Paragraph("Treasury par curve, observed" + (" and stressed" if md["feasible"] else ""), H2), _chart(cv)]))
    kr = [x["v"] for x in p["krdv01"]]
    s.append(KeepTogether([Paragraph("Where the rate risk sits: key-rate DV01 by maturity", H2), _chart(lambda ax: (ax.bar(KEY, kr, color=BLUE, width=.6), ax.set_ylabel("$ per bp", fontsize=7.5, color=MUTE)), h=1.9)]))
    sens = dict(zip(p["sensitivity"]["bp"], p["sensitivity"]["pnl"]))
    pick = [-200, -100, -50, 50, 100, 200, 300]
    s.append(KeepTogether([Paragraph("Stress test: parallel shifts, full repricing", H2), _tbl([["Shift"] + [f"{b:+d} bp" for b in pick], ["P&L"] + [usd(sens[b]) for b in pick], ["% of value"] + [f"{sens[b] / p['value']:+.2%}" for b in pick]], [.9 * inch] + [.85 * inch] * 7)]))
    rows = [["Scenario", "Feasible", "10Y move", "30Y move", "Modelled loss", "Distance"]]
    for x in r["scenarios"]:
        rows.append([x["name"], "Yes", *(f"{x['shock_bp'][KEY.index(t)]:+.{digits(x['shock_bp'][KEY.index(t)])}f} bp" for t in ("10Y", "30Y")), usd(x["loss"]), f"{x['distance']:.2f}"] if x["feasible"] else [x["name"], "No", "-", "-", f"max {usd(x.get('max_loss_in_limits'))}", "-"])
    source = {"half": "This is half of the portfolio's value, chosen when the report was made because the loss entered was not below the portfolio's value.",
              "start": "This is the loss the site starts with, a round number and not a forecast.", "entered": "This is the loss entered on the site."}[q.target_source]
    window = "all available data" if q.window_years is None else f"the last {q.window_years:g} year{'s' if q.window_years != 1 else ''}"
    settings = (f"Target loss: {usd(r['target_loss'], 2)}, {share(r['target_pct'])} of value. {source} Horizon: {r['horizon']} trading days. Yield behaviour learned from {window}. "
                f"Largest move at any maturity: {q.max_move:,.0f} bp. Negative yields {'allowed' if q.allow_negative else 'not allowed'}." + (f" History used from {q.hist_start}." if q.hist_start else ""))
    s.append(KeepTogether([Paragraph(f"Reverse stress test: what would lose {usd(r['target_loss'])}?", H2), Paragraph(settings, BODY), Spacer(1, 4), _tbl(rows, [2.2 * inch] + [.95 * inch] * 5),
                           Paragraph("Distance is measured in standard deviations of the estimated yield-change covariance. The minimum-distance scenario depends on that model; it is not a statement about the most likely future.", SMALL)]))
    lo, hi = h["wilson95"]
    s.append(KeepTogether([Paragraph("Historical comparison", H2), Paragraph(
        f"{h['n_breaches']:,} of {h['n_windows']:,} overlapping {r['horizon']}-day windows between {h['first']} and {h['last']} reached the target loss ({h['frequency']:.2%}). In the {h['n_independent']} non-overlapping windows the count is {h['k_independent']} "
        f"(95% Wilson interval {lo:.2%} to {hi:.2%}). The worst modelled loss was {usd(h['worst']['loss'])}, using the yield changes from {h['worst']['start']} to {h['worst']['end']}."
        + (f" {h['excluded']:,} windows were left out because {h['excluded_why']}." if h["excluded"] else ""), BODY), Spacer(1, 5),
        *([_tbl([["Closest historical windows", "Distance", "Modelled loss", "Reached target"]] + [[f"{n['start']} to {n['end']}", f"{n['distance']:.2f}", usd(n["loss"]), "Yes" if n["breached"] else "No"] for n in r["nearest"]], [2.6 * inch] + [1.2 * inch] * 3)] if r["nearest"] else [])]))
    v = p["var"]["20"]
    s.append(KeepTogether([Paragraph("Method, assumptions and limitations", H2)] + [Paragraph("- " + t, BODY) for t in (
        "Conventions: yields and IRR are compounded semiannually; clean prices are per 100 of face value; accrued interest uses ACT/ACT; DV01 is the average value change for a 1 bp parallel move in par yields up and down; Z-spreads are continuously compounded.",
        "Curve: Treasury par yields interpolated with PCHIP, bootstrapped to discount factors; no extrapolation beyond the longest published tenor.",
        "Holdings are discounted on the Treasury curve. Where a market price was supplied, a constant Z-spread is solved to match it and held fixed in every scenario.",
        "Shocks are instantaneous changes in par yields. Carry, roll-down, liquidity, taxes and transaction costs are not included in scenario losses.",
        f"Historical VaR replays yield changes, not security prices. The 20-day 99% VaR is {usd(v['var99'])} from {v['n']:,} overlapping windows.",
        f"Covariance: Ledoit-Wolf, {r['calibration']['n_days']:,} days from {r['calibration']['from']} to {r['calibration']['to']}, scaled to {r['horizon']} days assuming no serial correlation.",
        "Historical frequencies describe the sample. They are not probabilities of future loss.")] + [Spacer(1, 6), Paragraph("Data: US Department of the Treasury, Daily Treasury Par Yield Curve Rates (home.treasury.gov), end-of-day observations.", SMALL)]))
    if long:
        s += [Paragraph("All holdings", H2), listed(held)]
    doc.build(s, onFirstPage=page, onLaterPages=page)
    return out.getvalue()

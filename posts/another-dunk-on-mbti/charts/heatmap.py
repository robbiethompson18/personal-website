"""Predictor x outcome correlation heatmap (Altair, dark theme).

Cells show |r|. ROWS keeps the signs for reference (positive = more of the
predictor goes with more of the outcome; politics signed toward Republican),
but the chart, color and both sorts use only the absolute value. Color ramps BG -> carbon-red,
clamped at 0.6 so race -> spouse saturates instead of blowing out the scale.

Rows are ranked by mean |r| over Spouse Similarity and Education, the only two
columns every row has, so blanks can't move a row up or down.

Rules (Robbie, 2026-11-30): one outcome definition and one statistic per
column, observed r where possible, and no extrapolation: a cell no study
measured directly is None -> "—". Per-column definitions and per-cell sources
are in the post's "Appendix: Methodology".

"Big Five (all)" and MBTI are multiple R's (unsigned), except Spouse Similarity,
where both are the mean of the per-scale spouse correlations.
"""
import altair as alt

from theme import BG, FG, MUTED, GRID, HUE, fonts, save

# Outcomes = columns, in display order.
OUTCOMES = ["Spouse Similarity", "Education", "Job Performance", "Income",
            "Divorce", "Mortality", "Marriage Rate"]

# predictor -> signed r per outcome (None = no study measured it). Race and
# Zodiac are etas and the combined rows are multiple R's, so they're unsigned.
# Politics is signed toward Republican. Sources per cell: the post's appendix.
ROWS = {
    "IQ":               [.44,  .49,  .24,  .22, -.05, -.06,  .10],
    "Race":             [.75,  .28,  .09,  .17,  .13,  .02,  .18],
    "Parental SES":     [.40,  .41, None,  .15, -.05, -.02,  .02],
    "Politics":         [.60, -.10, None,  .00,  .00, -.01,  .12],
    "Big Five (all)":   [.13,  .18,  .17,  .21, None, None, None],
    "Conscientiousness":[.16,  .13,  .16,  .07, -.13, -.09, None],
    "Openness":         [.21,  .12,  .04,  .04, None, None, None],
    "Agreeableness":    [.11,  .08,  .08, -.10, -.18, -.04, None],
    "Extraversion":     [.08,  .13,  .08,  .10, None, -.07, None],
    "Neuroticism":      [.11, -.16, -.07, -.12,  .17,  .05, None],
    "MBTI":             [.07,  .23, None, None, None, None, None],
    "Zodiac":           [.00,  .01,  .00,  .01,  .00,  .00, None],
}


def _mean(vals):
    seen = [v for v in vals if v is not None]
    return sum(seen) / len(seen) if seen else 0.0


def _abs(v):
    return None if v is None else abs(v)


# Columns: strongest-first by mean |r|.
col_mean = {o: _mean([_abs(ROWS[p][i]) for p in ROWS]) for i, o in enumerate(OUTCOMES)}
col_order = sorted(OUTCOMES, key=lambda c: -col_mean[c])

# Rows: strongest-first by mean |r| over the columns every row has.
RANK_COLS = ["Spouse Similarity", "Education"]


def _row_score(pred):
    return _mean([abs(ROWS[pred][OUTCOMES.index(o)]) for o in RANK_COLS])


order = sorted(ROWS, key=lambda k: -_row_score(k))


def _fmt(r):
    if r is None:
        return "—"
    return f"{abs(r):.2f}".lstrip("0")


data = []
for pred in order:
    for out, r in zip(OUTCOMES, ROWS[pred]):
        data.append({
            "pred": pred, "out": out,
            "absr": _abs(r),
            "txt": _fmt(r),
            "nodata": r is None,
        })

width, height = 520, 470
f = fonts(width)

base = alt.Chart(alt.Data(values=data)).encode(
    x=alt.X("out:N", sort=col_order, title="Life Outcome  (Strongest First)",
            axis=alt.Axis(labelAngle=-30, labelLimit=200, orient="bottom")),
    y=alt.Y("pred:N", sort=order, title="Predictor  (Avg of Spouse + Education)",
            axis=alt.Axis(labelLimit=200)),
)

# Valued cells: red ramp. No-data cells: flat muted fill.
cells = base.transform_filter("datum.nodata == false").mark_rect(stroke=BG, strokeWidth=1.5).encode(
    color=alt.Color("absr:Q",
                    scale=alt.Scale(domain=[0, 0.6], range=[BG, HUE["carbon"]], clamp=True),
                    legend=alt.Legend(title="|r|", gradientLength=180)))
blanks = base.transform_filter("datum.nodata == true").mark_rect(
    fill=GRID, stroke=BG, strokeWidth=1.5)
labels = base.mark_text(fontSize=f["label"], fontWeight="bold").encode(
    text="txt:N",
    # Near-white on the dark theme; the light theme needs dark text on its pale cells.
    color=alt.condition("datum.nodata", alt.value(MUTED), alt.value("#f2f3f5" if BG != "#ffffff" else FG)))

chart = (cells + blanks + labels).properties(
    width=width, height=height,
    title=alt.TitleParams(text="What Predicts Life Outcomes?"))

save(chart, "heatmap", width)

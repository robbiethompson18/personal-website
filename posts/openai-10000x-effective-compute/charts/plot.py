"""Charts for the post "Did OpenAI Scale Effective Compute 10,000x in 2026?".

Regenerate all four from the post directory (posts/openai-10000x-effective-compute):
    uv run --with altair --with vl-convert-python python charts/plot.py

Data, all beside this script:
- openai_models.csv: log-perplexity per model from the chart data in Pachocki,
  "Perplexity and Intelligence" (2026), joined to Epoch's training-compute estimates
  (dataset of 2026-12-03).
- chinchilla_fits.csv: parameters of L(N, D) = E + A/N^alpha + B/D^beta.
- anthropic_loss_models.csv: loss on Anthropic's codebase per Claude model, from the
  data embedded in Figure 1 of Kaplan, "Measuring model capabilities for pacing the
  frontier" (2026), downloaded 2026-12-04. year is Anthropic's own date (internal
  release); epoch_model names the row of epoch_anthropic_flops.csv for the three models
  Epoch has FLOPs for.
- epoch_anthropic_flops.csv: Epoch's three FLOP estimates for Anthropic models.
- ncri15_2_scores_all_2026-12-04.csv: every NCRI 15.2 score, downloaded verbatim from
  Nanda's nocot-bench repository (scores_all.csv); ncri15_2_models_2026-12-04.csv is its
  release table.
- nanogpt_speedrun_records.csv: the track 1 world record table from the README of
  KellerJordan/modded-nanogpt, downloaded 2026-12-04. new_record is "no" for the two
  re-timings of record 21.
"""

import csv
import math
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import altair as alt

# isort: split
# Ruff sorts `theme` as local from this folder and as third-party from anywhere else;
# the split keeps the import order valid either way.
from theme import BG, FG, GRID, HUE, LAB, MUTED, fonts, save

HERE = Path(__file__).parent

# ---- Drawing conventions shared by the four charts -----------------------------------

# Plot area, the same for all four. The y axis gets a fixed extent so the four images
# come out the same size and their plot areas line up down the post.
WIDTH, HEIGHT = 560, 340
Y_AXIS_EXTENT = 78
# One color per lab on every chart; the speedrun belongs to neither lab.
LAB_COLORS = {"openai": LAB["OpenAI"], "anthropic": LAB["Anthropic"]}
SPEEDRUN_COLOR = HUE["water"]
# Solid lines assume 3x per year of compute growth, dashed lines use Epoch's FLOP
# estimates, dotted lines are fitted trends.
SOLID, DASHED, DOTTED = [1, 0], [6, 4], [1.5, 3.5]
# A label is drawn twice, first with this outline in the background color, so that a
# gridline behind it stops at the text.
HALO = {"stroke": BG, "strokeWidth": 5, "strokeJoin": "round"}

TOKENS_PER_PARAM = 200
LOSS_FLOOR = 0.6  # chosen somewhat arbitrarily; Pachocki (2026) gives no floor, and 0.68-0.70 is a level he expects models to reach
COMPUTE_GROWTH_PER_YEAR = 3.0


def series(points, x, y):
    """A chart of (x, y) points on the given axes, kept in the order given."""
    values = [{"x": px, "y": py, "order": i} for i, (px, py) in enumerate(points)]
    return alt.Chart(alt.Data(values=values)).encode(x=x, y=y, order="order:Q")


def label(x, y, lines, color, *, x_type="Q", bold=False, **position):
    """Text at a data position. `position` takes dx, dy, align and baseline; in a label
    of several lines they place the first line and the rest follow below it."""
    base = series([(x, y)], f"x:{x_type}", "y:Q")
    mark = {
        "text": lines,
        "color": color,
        "fontSize": fonts(WIDTH)["label"],
        "fontWeight": "bold" if bold else "normal",
        **position,
    }
    return [base.mark_text(**mark, **HALO), base.mark_text(**mark)]


def legend(entries, y, row_height=None, x=12):
    """Legend drawn as marks at pixel positions inside the plot. Vega-Lite's own legends
    cannot pair a dash pattern with a marker shape in one entry. Each entry is a dict
    with `text` and `color`, plus `dash` for a line and `shape` (with `filled`) for a
    marker. `y` is the first row's distance from the top of the plot; pick it, and
    `row_height` if need be, so the gridlines fall between rows."""
    f = fonts(WIDTH)
    row_height = row_height or 1.5 * f["legend"]
    anchor = alt.Chart(alt.Data(values=[{}]))
    layers = []
    for i, entry in enumerate(entries):
        row_y = alt.value(y + i * row_height)
        if "dash" in entry:
            layers.append(
                anchor.mark_rule(
                    color=entry["color"],
                    strokeDash=entry["dash"],
                    strokeWidth=entry.get("stroke_width", 2),
                ).encode(x=alt.value(x), x2=alt.value(x + 30), y=row_y)
            )
        if "shape" in entry:
            layers.append(
                anchor.mark_point(
                    shape=entry["shape"],
                    size=45,
                    opacity=1,
                    strokeWidth=1.5,
                    stroke=entry["color"],
                    fill=entry["color"] if entry.get("filled", True) else BG,
                ).encode(x=alt.value(x + 15), y=row_y)
            )
        layers.append(
            anchor.mark_text(
                text=entry["text"],
                color=FG,
                fontSize=f["legend"],
                align="left",
                baseline="middle",
            ).encode(x=alt.value(x + 38), y=row_y)
        )
    return layers


def year_axis(first_year, last_year, pad_left, pad_right):
    return alt.X(
        "x:Q",
        title=None,
        scale=alt.Scale(
            domain=[first_year - pad_left, last_year + pad_right], nice=False
        ),
        axis=alt.Axis(
            values=list(range(first_year, last_year + 1)), format="d", grid=False
        ),
    )


def multiplier_axis(title, domain, ticks):
    """Log axis of multiples, with the 1x gridline drawn brighter than the rest."""
    is_one = "datum.value === 1"
    return alt.Y(
        "y:Q",
        title=title,
        scale=alt.Scale(type="log", domain=domain, nice=False),
        axis=alt.Axis(
            values=ticks,
            labelExpr="format(datum.value, ',') + 'x'",
            gridColor={"condition": {"test": is_one, "value": MUTED}, "value": GRID},
            minExtent=Y_AXIS_EXTENT,
            maxExtent=Y_AXIS_EXTENT,
        ),
    )


def multiplier_label(v):
    """About one significant figure: 2,000x, 5x, 0.8x. From 1x up to 2x one decimal is
    kept (1.5x), because rounding there would put the label on the 1x line or double
    it."""
    two_figures = float(f"{v:.2g}")
    rounded = two_figures if 1 <= two_figures < 2 else float(f"{v:.1g}")
    return f"{rounded:,g}x"


# ---- Method I: loss against the Chinchilla scaling law -------------------------------

# The earliest Claude with a loss and an Epoch FLOP estimate.
ANTHROPIC_REFERENCE_MODEL = "Claude 2"
ANTHROPIC_FRONTIER_SERIES = "released, lowest so far"
# Where each Epoch point's label sits.
OPENAI_EPOCH_LABEL_POSITION = {
    "GPT-4": {"dy": 11, "baseline": "top"},
    "GPT-4.5": {"dy": 13, "baseline": "top"},
    "GPT-5 / 5.1": {"dy": -55, "baseline": "top"},  # both lines above the 1x gridline
    "GPT-6 Astra": {"dx": 11, "dy": -5, "align": "left"},
}
ANTHROPIC_EPOCH_LABEL_POSITION = {  # both below the 1x gridline
    "3.5 Sonnet": {"dy": 16, "baseline": "top"},
    "3.7 Sonnet": {"dy": 11, "baseline": "top"},
}
IMPROVEMENT_LEGEND_Y = 28


def load_models():
    with open(HERE / "openai_models.csv") as f:
        rows = list(csv.DictReader(f))
    for r in rows:
        r["year"] = float(r["year"])
        r["log_perplexity"] = float(r["log_perplexity"])
        r["epoch_training_flop"] = (
            float(r["epoch_training_flop"]) if r["epoch_training_flop"] else None
        )
    return rows


def load_anthropic_loss_models():
    with open(HERE / "epoch_anthropic_flops.csv") as f:
        epoch = {
            r["epoch_model"]: float(r["epoch_training_flop"]) for r in csv.DictReader(f)
        }
    with open(HERE / "anthropic_loss_models.csv") as f:
        return [
            {
                "model": r["model"],
                "series": r["series"],
                "year": float(r["year"]),
                "log_perplexity": float(r["loss"]),
                "epoch_training_flop": epoch.get(r["epoch_model"]),
            }
            for r in csv.DictReader(f)
        ]


def load_fit(name):
    with open(HERE / "chinchilla_fits.csv") as f:
        for r in csv.DictReader(f):
            if r["fit"] == name:
                return {"label": r["label"]} | {
                    k: float(r[k]) for k in ("E", "A", "B", "alpha", "beta")
                }
    raise KeyError(name)


def reducible_loss(params, fit):
    """Chinchilla loss above its floor for a model of `params` parameters trained on
    TOKENS_PER_PARAM tokens per parameter."""
    tokens = TOKENS_PER_PARAM * params
    return fit["A"] / params ** fit["alpha"] + fit["B"] / tokens ** fit["beta"]


def flops(params):
    return 6 * params * TOKENS_PER_PARAM * params


def flops_for_reducible_loss(target, fit):
    lo, hi = 1e3, 1e40  # parameters; bisect in log space
    for _ in range(300):
        mid = math.sqrt(lo * hi)
        if reducible_loss(mid, fit) > target:
            lo = mid
        else:
            hi = mid
    return flops(mid)


def recipe_2022_flops(models, fit, floor, reference="GPT-3.5"):
    """FLOPs the Chinchilla recipe needs for each model's loss on its lab's set.

    Chinchilla's own floor (1.69) is above every loss here, so only its shape is used:
    the loss above `floor` is taken as proportional to Chinchilla's reducible loss,
    scaled so that the reference model costs what Epoch says it cost.
    """
    ref = next(m for m in models if m["model"] == reference)
    ref_params = math.sqrt(ref["epoch_training_flop"] / (6 * TOKENS_PER_PARAM))
    scale = (ref["log_perplexity"] - floor) / reducible_loss(ref_params, fit)
    return [
        flops_for_reducible_loss((m["log_perplexity"] - floor) / scale, fit)
        for m in models
    ]


def anthropic_loss_floor(models):
    """Anthropic publishes no floor for its set. Put it the same fraction below
    Anthropic's newest internal model as LOSS_FLOOR is below OpenAI's internal model."""
    return (
        LOSS_FLOOR * models[-1]["log_perplexity"] / load_models()[-1]["log_perplexity"]
    )


def add_algorithmic_improvement(models, floor, reference):
    """Sets each model's 2022-recipe FLOPs over its actual FLOPs, the reference model
    being 1x. vs_trend takes actual FLOPs to grow COMPUTE_GROWTH_PER_YEAR from the
    reference model; vs_epoch uses Epoch's estimate and is None where Epoch has none."""
    ref = next(m for m in models if m["model"] == reference)
    recipe = recipe_2022_flops(models, load_fit("hoffmann2022"), floor, reference)
    for m, r in zip(models, recipe):
        trend = ref["epoch_training_flop"] * COMPUTE_GROWTH_PER_YEAR ** (
            m["year"] - ref["year"]
        )
        m["vs_trend"] = r / trend
        m["vs_epoch"] = (
            r / m["epoch_training_flop"] if m["epoch_training_flop"] else None
        )


def openai_algorithmic_improvement():
    models = load_models()
    add_algorithmic_improvement(models, LOSS_FLOOR, "GPT-3.5")
    return models


def anthropic_algorithmic_improvement():
    models = load_anthropic_loss_models()
    add_algorithmic_improvement(
        models, anthropic_loss_floor(models), ANTHROPIC_REFERENCE_MODEL
    )
    return models


def improvement_layers(line, epoch_pts, color, x, y):
    """The marks both Method I charts share: the solid 3x-per-year line and the dashed
    line through the models Epoch has FLOPs for."""
    trend = series([(m["year"], m["vs_trend"]) for m in line], x, y)
    epoch = series([(m["year"], m["vs_epoch"]) for m in epoch_pts], x, y)
    return [
        epoch.mark_line(color=color, strokeWidth=1.5, strokeDash=DASHED),
        trend.mark_line(color=color, strokeWidth=2),
        trend.mark_point(color=color, filled=True, size=45, opacity=1),
        epoch.mark_point(color=color, filled=True, size=70, opacity=1, shape="diamond"),
    ]


def improvement_legend(color, reference):
    return [
        {
            "text": f"Actual FLOPs: 3x per Year from {reference}",
            "color": color,
            "dash": SOLID,
            "shape": "circle",
        },
        {
            "text": "Actual FLOPs: Epoch's Estimates",
            "color": color,
            "dash": DASHED,
            "stroke_width": 1.5,
            "shape": "diamond",
        },
    ]


def decade_domain(values):
    """(domain, ticks): whole decades around the values, with at least 0.3 of a decade
    of room at each end. The domain runs a little past the end ticks so their labels
    stay inside the plot."""
    lo = math.floor(math.log10(min(values)) - 0.3)
    hi = math.ceil(math.log10(max(values)) + 0.3)
    return [10.0**lo / 1.4, 10.0**hi * 1.4], [10.0**k for k in range(lo, hi + 1)]


def chart_method_1_openai():
    """Method I: algorithmic improvement since GPT-3.5 for each OpenAI model."""
    color = LAB_COLORS["openai"]
    models = openai_algorithmic_improvement()
    epoch_pts = [m for m in models if m["vs_epoch"]]
    newest = models[-1]
    domain, ticks = decade_domain(
        [m["vs_trend"] for m in models] + [m["vs_epoch"] for m in epoch_pts]
    )
    x = year_axis(math.floor(models[0]["year"]), math.ceil(newest["year"]), 0.1, 0.65)
    y = multiplier_axis("2022-Recipe FLOPs ÷ Actual FLOPs", domain, ticks)
    layers = improvement_layers(models, epoch_pts, color, x, y)
    layers += label(
        newest["year"],
        newest["vs_trend"],
        [newest["model"], multiplier_label(newest["vs_trend"])],
        color,
        bold=True,
        dx=-9,
        dy=-12,
        align="right",
    )
    for m in epoch_pts:
        if m["model"] in OPENAI_EPOCH_LABEL_POSITION:
            layers += label(
                m["year"],
                m["vs_epoch"],
                [m["model"].split(" /")[0], multiplier_label(m["vs_epoch"])],
                color,
                **OPENAI_EPOCH_LABEL_POSITION[m["model"]],
            )
    layers += legend(improvement_legend(color, "GPT-3.5"), y=IMPROVEMENT_LEGEND_Y)
    chart = alt.layer(*layers).properties(
        width=WIDTH, height=HEIGHT, title="OpenAI Algorithmic Improvement Since GPT-3.5"
    )
    save(chart, "method-1-algorithmic-improvement", WIDTH)


def chart_method_1_anthropic():
    """Method I on Anthropic's loss curve, with Claude 2 as 1x."""
    color = LAB_COLORS["anthropic"]
    models = anthropic_algorithmic_improvement()
    newest = models[-1]
    line = [m for m in models if m["series"] == ANTHROPIC_FRONTIER_SERIES] + [newest]
    off_line = [m for m in models if m not in line]
    epoch_pts = [m for m in models if m["vs_epoch"]]
    domain, ticks = decade_domain(
        [m["vs_trend"] for m in models] + [m["vs_epoch"] for m in epoch_pts]
    )
    x = year_axis(math.floor(models[0]["year"]), math.ceil(newest["year"]), 0.1, 0.3)
    y = multiplier_axis("2022-Recipe FLOPs ÷ Actual FLOPs", domain, ticks)
    layers = improvement_layers(line, epoch_pts, color, x, y)
    layers.append(
        series([(m["year"], m["vs_trend"]) for m in off_line], x, y).mark_point(
            stroke=color, fill=BG, size=45, opacity=1, strokeWidth=1.5
        )
    )
    layers += label(
        newest["year"],
        newest["vs_trend"],
        ["Internal model", multiplier_label(newest["vs_trend"])],
        color,
        bold=True,
        dx=-9,
        dy=-20,
        align="right",
    )
    for m in epoch_pts:
        if m["model"] in ANTHROPIC_EPOCH_LABEL_POSITION:
            layers += label(
                m["year"],
                m["vs_epoch"],
                [m["model"], multiplier_label(m["vs_epoch"])],
                color,
                **ANTHROPIC_EPOCH_LABEL_POSITION[m["model"]],
            )
    layers += legend(
        improvement_legend(color, ANTHROPIC_REFERENCE_MODEL)
        + [
            {
                "text": "Other Releases, Earlier Internal Models",
                "color": color,
                "shape": "circle",
                "filled": False,
            }
        ],
        y=IMPROVEMENT_LEGEND_Y,
    )
    chart = alt.layer(*layers).properties(
        width=WIDTH,
        height=HEIGHT,
        title=f"Anthropic Algorithmic Improvement Since {ANTHROPIC_REFERENCE_MODEL}",
    )
    save(chart, "method-1-anthropic-algorithmic-improvement", WIDTH)


# ---- NCRI over time ------------------------------------------------------------------

NCRI_SCORES = "ncri15_2_scores_all_2026-12-04.csv"
NCRI_MODELS = "ncri15_2_models_2026-12-04.csv"
# lab: (name, where the label of its newest best model sits)
NCRI_LABS = {
    "openai": ("OpenAI", {"dy": -27}),
    "anthropic": ("Anthropic", {"dx": 10, "dy": -12, "align": "left"}),
}


def decimal_year(iso_date):
    d = date.fromisoformat(iso_date)
    start = date(d.year, 1, 1)
    return d.year + (d - start).days / (date(d.year + 1, 1, 1) - start).days


def load_ncri():
    with open(HERE / NCRI_SCORES) as f:
        return {r["slug"]: float(r["ncri"]) for r in csv.DictReader(f)}


def load_ncri_lab_releases():
    """Every OpenAI and Anthropic model in the NCRI release table, in release order."""
    ncri = load_ncri()
    with open(HERE / NCRI_MODELS) as f:
        return sorted(
            (
                {
                    "lab": r["lab"],
                    "name": r["slug"].removeprefix(r["lab"] + "_"),
                    "year": decimal_year(r["release_date"]),
                    "ncri": ncri[r["slug"]],
                }
                for r in csv.DictReader(f)
                if r["lab"] in NCRI_LABS
            ),
            key=lambda r: r["year"],
        )


def least_squares_line(xs, ys):
    """(slope, intercept) of the ordinary least squares line through the points."""
    mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
    slope = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sum(
        (x - mx) ** 2 for x in xs
    )
    return slope, my - slope * mx


def ncri_best_so_far(lab_rows):
    """The models that set a new best NCRI for their lab, in release order."""
    best = []
    for r in lab_rows:
        if not best or r["ncri"] > best[-1]["ncri"]:
            best.append(r)
    return best


def score_label(score):
    """An NCRI score to two significant figures: 159.04 -> 160, 55.21 -> 55."""
    return f"{float(f'{score:.2g}'):.0f}"


def display_name(api_id):
    """gpt-6-astra -> GPT-6 Astra, claude-fable-5.1 -> Claude Fable 5.1."""
    words = api_id.split("-")
    if words[0] == "gpt":
        words = ["GPT-" + words[1], *words[2:]]
    return " ".join(w if w.startswith("GPT-") else w.capitalize() for w in words)


def chart_ncri_over_time():
    """NCRI against release date for every OpenAI and Anthropic model in the release
    table."""
    rows = load_ncri_lab_releases()
    first_year, last_year = math.floor(rows[0]["year"]), math.ceil(rows[-1]["year"])
    # room for the first label on the left and the newest on the right
    x = year_axis(first_year + 1, last_year, 0.7, 0.9)
    top, tick_step = 180, 20  # room above the newest label
    y = alt.Y(
        "y:Q",
        title="NCRI 15.2",
        scale=alt.Scale(domain=[0, top], nice=False),
        axis=alt.Axis(
            values=list(range(0, top, tick_step)),
            minExtent=Y_AXIS_EXTENT,
            maxExtent=Y_AXIS_EXTENT,
        ),
    )
    layers, labels, legend_entries = [], [], []
    for lab, (lab_name, newest_position) in NCRI_LABS.items():
        color = LAB_COLORS[lab]
        lab_rows = [r for r in rows if r["lab"] == lab]
        best = ncri_best_so_far(lab_rows)
        slope, intercept = least_squares_line(
            [r["year"] for r in best], [r["ncri"] for r in best]
        )
        every = series([(r["year"], r["ncri"]) for r in lab_rows], x, y)
        best_so_far = series([(r["year"], r["ncri"]) for r in best], x, y)
        trend = series(
            [(r["year"], intercept + slope * r["year"]) for r in (best[0], best[-1])],
            x,
            y,
        )
        layers += [
            every.mark_point(color=color, filled=True, size=30, opacity=0.5),
            # dotted: dashes are kept for Epoch's FLOPs on the Method I charts
            trend.mark_line(color=color, strokeWidth=2, strokeDash=DOTTED),
            best_so_far.mark_line(color=color, strokeWidth=2),
            best_so_far.mark_point(color=color, filled=True, size=45, opacity=1),
        ]
        for r, position in (
            (best[0], {"dy": 11, "baseline": "top"}),
            (best[-1], newest_position),
        ):
            labels += label(
                r["year"],
                r["ncri"],
                [display_name(r["name"]), score_label(r["ncri"])],
                color,
                bold=True,
                **position,
            )
        legend_entries += [
            {
                "text": f"{lab_name}: Best Score So Far",
                "color": color,
                "dash": SOLID,
                "shape": "circle",
            },
            {
                "text": f"{lab_name} Trend: {slope:.0f} Points per Year",
                "color": color,
                "dash": DOTTED,
            },
        ]
    # Two legend rows in each gap between gridlines.
    gridline_gap = HEIGHT * tick_step / top
    layers += labels + legend(legend_entries, gridline_gap / 4, gridline_gap / 2)
    chart = alt.layer(*layers).properties(
        width=WIDTH, height=HEIGHT, title="NCRI Over Time, OpenAI and Anthropic"
    )
    save(chart, "ncri-over-time-openai-anthropic", WIDTH)


# ---- Method III: NanoGPT speedrun -----------------------------------------------------

SPEEDRUN_RECORDS = "nanogpt_speedrun_records.csv"


def load_speedrun_records():
    with open(HERE / SPEEDRUN_RECORDS) as f:
        return [
            {
                "record": int(r["record"]),
                "minutes": float(r["minutes"]),
                "date": date.fromisoformat(r["date"]),
                "year": decimal_year(r["date"]),
            }
            for r in csv.DictReader(f)
        ]


def speedrun_speedups(rows):
    """(each entry's speed as a multiple of the first record's, the average multiple
    per year)."""
    first, last = rows[0], rows[-1]
    speedup = [first["minutes"] / r["minutes"] for r in rows]
    per_year = speedup[-1] ** (1 / (last["year"] - first["year"]))
    return speedup, per_year


def utc_ms(d):
    """A date as the milliseconds since 1970 that Vega's UTC time scale takes."""
    return datetime(d.year, d.month, d.day, tzinfo=UTC).timestamp() * 1000


def duration_label(minutes):
    """45 -> 45 minutes. Under a minute, seconds to one significant figure: 0.665 -> 40
    seconds."""
    if minutes >= 1:
        return f"{minutes:g} minutes"
    return f"{float(f'{minutes * 60:.1g}'):g} seconds"


def chart_method_4_nanogpt_speedrun():
    """Training speedup on the NanoGPT speedrun, with the first record as 1x."""
    rows = load_speedrun_records()
    first, last = rows[0], rows[-1]
    speedup, per_year = speedrun_speedups(rows)
    half_years = [
        date(year, month, 1)
        for year in range(first["date"].year, last["date"].year + 1)
        for month in (1, 7)
        if first["date"] <= date(year, month, 1) <= last["date"]
    ]
    x = alt.X(
        "x:T",
        title=None,
        scale=alt.Scale(
            type="utc",
            domain=[
                utc_ms(first["date"] - timedelta(days=36)),
                utc_ms(last["date"] + timedelta(days=36)),
            ],
            nice=False,
        ),
        axis=alt.Axis(
            values=[utc_ms(d) for d in half_years], format="%b %Y", grid=False
        ),
    )
    y = alt.Y(
        "y:Q",
        title="Speedup Over First Record",
        scale=alt.Scale(type="log", domain=[0.65, 150], nice=False),
        axis=alt.Axis(
            values=[1, 2, 5, 10, 20, 50, 100],
            labelExpr="datum.value + 'x'",
            minExtent=Y_AXIS_EXTENT,
            maxExtent=Y_AXIS_EXTENT,
        ),
    )
    records = series([(utc_ms(r["date"]), v) for r, v in zip(rows, speedup)], x, y)
    average = series(
        [(utc_ms(first["date"]), 1), (utc_ms(last["date"]), speedup[-1])], x, y
    )
    middle = first["date"] + (last["date"] - first["date"]) / 2
    layers = [
        average.mark_line(color=MUTED, strokeWidth=1.5, strokeDash=DASHED),
        records.mark_line(
            color=SPEEDRUN_COLOR, strokeWidth=2, interpolate="step-after"
        ),
        records.mark_point(color=SPEEDRUN_COLOR, filled=True, size=14, opacity=1),
        *label(
            utc_ms(middle),
            math.sqrt(speedup[-1]),
            f"Average: {per_year:.1f}x per year",
            MUTED,
            x_type="T",
            dx=10,
            dy=8,
            align="left",
            baseline="top",
        ),
    ]
    for r, v, position in (
        (first, 1, {"dx": 8, "dy": 8, "align": "left", "baseline": "top"}),
        (last, speedup[-1], {"dx": -10, "dy": -11, "align": "right"}),
    ):
        layers += label(
            utc_ms(r["date"]),
            v,
            f"Record {r['record']}, {r['date']:%b %Y}: "
            f"{duration_label(r['minutes'])}, {v:.0f}x",
            SPEEDRUN_COLOR,
            x_type="T",
            bold=True,
            **position,
        )
    chart = alt.layer(*layers).properties(
        width=WIDTH,
        height=HEIGHT,
        title="Algorithmic Efficiency on the NanoGPT Speedrun",
    )
    save(chart, "method-4-nanogpt-speedrun", WIDTH)


if __name__ == "__main__":
    chart_method_1_openai()
    chart_method_1_anthropic()
    chart_ncri_over_time()
    chart_method_4_nanogpt_speedrun()

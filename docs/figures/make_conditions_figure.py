"""
Draws the three study conditions as three phone lock screens (IsraHCI 2027 paper, Figure 1).

    python docs/figures/make_conditions_figure.py

Writes conditions.pdf (vector, for LaTeX) and conditions.png (preview) next to this file. The Standard
message is one of the fixed pool; the Affective message was written by the system for a scripted
participant (tools/check_memory_scenarios.py).
"""
import os

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import Circle, FancyBboxPatch

INK = "#0b0b0b"
MUTED = "#6b6a66"
SCREEN = "#f4f4f2"
BLUE = "#2a78d6"
ORANGE = "#d2551f"

fig, ax = plt.subplots(figsize=(7.2, 2.95))
ax.set_xlim(0, 300)
ax.set_ylim(8, 131)
ax.axis("off")

PHONES = [
    (8, "Reactive", "the agent waits", None, None, MUTED),
    (106, "Standard Proactive", "the agent invites", "Ready to chat?", "now", BLUE),
    (204, "Affective Proactive", "the agent reaches out from memory",
     "Good luck with your\nstatistics exam tomorrow,\nDana; how are you\nfeeling about it?", "now", ORANGE),
]

for x, title, role, message, when, colour in PHONES:
    w, top, bottom = 88, 112, 22
    ax.text(x + w / 2, 126, title, ha="center", va="center", fontsize=9.6, fontweight="bold", color=INK)
    # the phone
    ax.add_patch(FancyBboxPatch((x, bottom), w, top - bottom, boxstyle="round,pad=0,rounding_size=7",
                                facecolor="#1f1f1f", edgecolor="#1f1f1f", linewidth=1.0))
    ax.add_patch(FancyBboxPatch((x + 3, bottom + 3), w - 6, top - bottom - 6, boxstyle="round,pad=0,rounding_size=5",
                                facecolor=SCREEN, edgecolor="none"))
    ax.add_patch(Circle((x + w / 2, top - 6.5), 1.3, facecolor="#1f1f1f", edgecolor="none"))
    ax.text(x + w / 2, top - 19, "14:32", ha="center", va="center", fontsize=15, color=INK)
    ax.text(x + w / 2, top - 28, "Tuesday 8 December", ha="center", va="center", fontsize=6.4, color=MUTED)
    if message is None:
        ax.text(x + w / 2, 52, "no notification", ha="center", va="center", fontsize=7.6, color=MUTED, style="italic")
    else:
        lines = message.count("\n") + 1
        height = 13 + 6.2 * lines
        y0 = 72 - height
        ax.add_patch(FancyBboxPatch((x + 7, y0), w - 14, height, boxstyle="round,pad=0,rounding_size=3",
                                    facecolor="white", edgecolor=colour, linewidth=1.2))
        ax.add_patch(Circle((x + 12.5, y0 + height - 6), 2.3, facecolor=colour, edgecolor="none"))
        ax.text(x + 17, y0 + height - 6, "Lexi", ha="left", va="center", fontsize=7.4, fontweight="bold", color=INK)
        ax.text(x + w - 10, y0 + height - 6, when, ha="right", va="center", fontsize=6.2, color=MUTED)
        ax.text(x + 10.5, y0 + height - 12, message, ha="left", va="top", fontsize=6.9, color=INK, linespacing=1.3)
    ax.text(x + w / 2, 15, role, ha="center", va="center", fontsize=7.4, color=colour if message else MUTED,
            fontweight="bold")

here = os.path.dirname(os.path.abspath(__file__))
for ext, extra in (("pdf", {}), ("png", {"dpi": 220})):
    fig.savefig(os.path.join(here, f"conditions.{ext}"), bbox_inches="tight", pad_inches=0.05, **extra)
print("written: conditions.pdf, conditions.png in", here)

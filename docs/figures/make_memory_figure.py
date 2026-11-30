"""
Draws the memory design of Lexi as a figure (docs/REVIEW.md M1-M5, D34).

    python docs/figures/make_memory_figure.py

Writes memory_design.pdf (vector, for LaTeX), memory_design.svg (editable) and memory_design.png
(preview / slides) next to this file. Edit the texts below and run it again to update the figure.
"""
import os

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch

INK = "#0b0b0b"        # text
MUTED = "#52514e"      # secondary text, arrows, neutral borders
NEUTRAL = ("#f4f4f2", "#52514e")   # (fill, border): process steps
STORE = ("#e6eff9", "#2a78d6")     # what is stored
CHAT = ("#e3f5ee", "#168f64")      # use in the conversation
NOTIFY = ("#fdeae2", "#d2551f")    # use in the notification

fig, ax = plt.subplots(figsize=(7.4, 8.3))
ax.set_xlim(0, 100)
ax.set_ylim(0, 100)
ax.axis("off")


def box(x0, y0, x1, y1, style, title, body, centered=False):
    fill, edge = style
    ax.add_patch(FancyBboxPatch((x0, y0), x1 - x0, y1 - y0, boxstyle="round,pad=0,rounding_size=1.4",
                                facecolor=fill, edgecolor=edge, linewidth=1.3))
    ax.text((x0 + x1) / 2, y1 - 1.6, title, ha="center", va="top", fontsize=9.6, fontweight="bold", color=INK)
    if centered:
        ax.text((x0 + x1) / 2, y1 - 5.6, body, ha="center", va="top", fontsize=8.0, color=INK, linespacing=1.35)
    else:
        ax.text(x0 + 2.2, y1 - 5.6, body, ha="left", va="top", fontsize=8.0, color=INK, linespacing=1.35)


def arrow(start, end, dashed=False):
    ax.add_patch(FancyArrowPatch(start, end, arrowstyle="-|>", mutation_scale=13, linewidth=1.3, color=MUTED,
                                 linestyle=(0, (4, 3)) if dashed else "solid", shrinkA=0, shrinkB=0))


# 1. when
box(22, 90.5, 78, 98.5, NEUTRAL, "A conversation ends",
    "Finish button, or 30 minutes without a message", centered=True)

# 2. building
box(12, 71, 88, 85.5, NEUTRAL, "Memory builder (identical in all three conditions)",
    "Two language-model calls per finished conversation.\n"
    "Only what the participant wrote is used; no speculation.\n"
    "Each conversation is stored exactly once.", centered=True)

# 3. what is stored
box(4, 47.5, 38, 64.5, STORE, "Conversation record",
    "A dated summary and\n"
    "0-5 scored events.\n"
    "Kept for the analysis.")
box(44, 47.5, 96, 64.5, STORE, "Memory document (per participant)",
    "Lasting facts about the person, and items:\n"
    "events (with a date) and ongoing topics,\n"
    "each open or settled. The model returns\n"
    "changes; the code applies them.")

# 4. how it is used
box(4, 19, 46, 41, CHAT, "In every conversation",
    "All three conditions, identically.\n"
    "The agent starts from:\n"
    "  - its persona\n"
    "  - today's date\n"
    "  - the memory document, with\n"
    "    timing worked out from today")
box(54, 19, 96, 41, NOTIFY, "In the Affective notification",
    "One open item, chosen by fixed rules:\n"
    "  1. an event today or tomorrow\n"
    "  2. an event of the last 3 days\n"
    "  3. an ongoing topic\n"
    "  else a fixed warm message.\n"
    "Every question is asked once.")

arrow((50, 90.5), (50, 85.5))
arrow((34, 71), (22, 64.5))
arrow((62, 71), (70, 64.5))
arrow((58, 47.5), (32, 41))
arrow((78, 47.5), (78, 41))
arrow((54, 22.5), (46, 22.5), dashed=True)   # a notification about an item adds that item to its conversation
ax.text(50, 16.6, "a conversation opened from a notification about an item\n"
                  "is also given that item and an excerpt of where it was talked about",
        ha="center", va="center", fontsize=7.6, color=MUTED, style="italic", linespacing=1.3)

# 5. the three conditions
ax.plot([4, 96], [12.2, 12.2], color="#c9c8c2", linewidth=0.8)
ax.text(4, 10.2, "What each condition sends", ha="left", va="center", fontsize=8.6, fontweight="bold", color=INK)
for x0, x1, name, text in ((4, 32.5, "Reactive", "no notifications"),
                           (35.75, 64.25, "Standard Proactive", "neutral message from a fixed\npool; no memory, no name"),
                           (67.5, 96, "Affective Proactive", "memory-based message\n(right-hand box above)")):
    ax.add_patch(FancyBboxPatch((x0, 0.8), x1 - x0, 7.4, boxstyle="round,pad=0,rounding_size=1.0",
                                facecolor="white", edgecolor=MUTED, linewidth=1.0))
    ax.text((x0 + x1) / 2, 7.2, name, ha="center", va="top", fontsize=8.4, fontweight="bold", color=INK)
    ax.text((x0 + x1) / 2, 4.9, text, ha="center", va="top", fontsize=7.6, color=INK, linespacing=1.25)

here = os.path.dirname(os.path.abspath(__file__))
for ext, extra in (("pdf", {}), ("svg", {}), ("png", {"dpi": 220})):
    fig.savefig(os.path.join(here, f"memory_design.{ext}"), bbox_inches="tight", pad_inches=0.08, **extra)
print("written: memory_design.pdf, .svg, .png in", here)

# Block diagram editor: testing status (2026-12-28)

| | Tests | Pass | Known failures |
|---|---|---|---|
| Diagram logic (`npm run test:unit`, a few seconds) | 59 | 56 | 3 (K1 to K3) |
| Page in a real browser (`npm run test:browser`, about 35 s) | 73 | 73 | 0 |

The same tests on the last commit (`c348d00`) give 22 failures in the logic and 36 in the browser. They are not 58 different bugs:
several fail for the same reason.

**Not tested:** the editor inside a real VS Code window. The browser tests load the real page with a simulated extension.

## How it works

- `tests/unit/links.test.ts`: one example for each rule of the links.
- `tests/unit/properties.test.ts`: random sequences of changes. After each one the links must have only horizontal and vertical lines,
  all joined, and the same connections. For a longer search: `TEST_RUNS=8000 TEST_SEED=5 npm run test:unit`.
- `tests/browser`: mouse and keyboard on the page. The first time on a computer: `npx playwright install chromium`.
- `tests/browser/questions.spec.ts`: takes the pictures of the questions below, without deciding what is correct.
- The known failures are marked with `it.fails`. When one is fixed its test complains, and the mark has to be removed.

## Known failures

### K1. Some changes modify the diagram that they receive
Moving a segment or a target, deleting a block and rotating a link change the previous diagram as well as returning the new one.
The editor compares and merges the previous and new diagrams, so a change could be missed. No visible failure found so far.
Not simple: other functions rely on it.

### K2. Junctions with two perpendicular branches break when a branch is moved
The editor never makes these junctions, but some diagrams written by hand have them. In `PySysLinkBaseBundle/tests/high_level`:
`dc_motor`, `signal_filter`, `water_tanks`, `riccati_equation`, `rlc_circuit` and `vhdl_filter`.
Possible fix: convert them when the diagram is opened.

![](images/compare/k2.png)

### K3. A block dropped exactly on top of another one can take its link
Both input ports are in the same place, and the link goes to the first block of the file. It needs an exact overlap.

## Questions: what should happen?

### Q1. A target is dropped on a segment of another link
Now it stays there, free, although it looks connected. A link can not have two sources, so they can not be merged.
Proposal: leave it, but draw free targets differently from connected ones.

![](images/q1-target-on-segment.png)

### Q2. A link is dropped on an input port that already has one
Now both are connected to the same port. Proposal: do not connect the second one, as in Simulink.

![](images/q2-occupied-port.png)

### Q3. A link arrives from the back of the block
Now it crosses the block. The same happens when the block is moved to the other side of its link (`q6-2-after.png`).
Proposal: leave it, as going around the block is automatic rerouting.

![](images/q3-from-the-back.png)

### Q4. Only one block is rotated
Now the arrow arrives sideways, until another element is dropped: then it gets a segment to enter straight.
If it was straightened at once, each rotation could add segments, and 4 rotations would not give the same shape.
Proposal: leave it while the block is selected, and straighten it when it is unselected.

| Rotated | After moving the other block |
|---|---|
| ![](images/q4-2-rotated.png) | ![](images/q4-3-after-moving-the-other-block.png) |

### Q5. After rotating several blocks they can be off the grid
The center of the selection is not always on the grid. For example, A ends at 455,-15. After 4 rotations it is exactly back.
Proposal: round the center to the grid. It has to be checked that 4 rotations still give the same.

### Q6. Old diagrams with links that arrive sideways
The first time that anything is dropped, all of them get the segment to enter straight, not only the link that was moved.
Proposal: leave it.

### Q7. Several elements that are not aligned to the grid are moved
Now the first one goes to the grid and the others keep their distance to it. Before, each one was rounded and the shape changed.
Proposal: leave it.

## Fixed

| Was wrong | Now |
|---|---|
| A free target dropped on a free source, or the reverse, did not merge | They become one link |
| A connected source could not be selected | It is grabbed 9 px outside the block, following its rotation; its dot is always at the end of the link, and it is seen with the mouse over it |
| Moving everything lost part of the selection, bent links and left arrows pointing to another side | Selection, shape and arrows are kept |
| Rotating several elements deformed the links, and they turned to the opposite side | Around the center of the selection; 4 and 8 times give exactly the start |
| Clockwise and counterclockwise pressed fast were added | They cancel each other |
| Arrows of vertical links without corners pointed to the side | They follow the last line |
| A link dropped sideways on an input port entered from the side | A 20 px segment enters straight, following the rotation of the block |
| The links of a block at x = 0 or y = 0 did not follow it | They follow it |
| Connections lost when a port was aligned with the previous segment, or next to the output port of another block | They are kept |
| Diagonal lines while dragging a link of one segment, and after pasting | Only horizontal and vertical lines |
| A link pasted without its blocks was connected to blocks that do not exist | Its ends are free |
| A click on a port, or Ctrl + click on a link, left an empty link | Nothing is added |
| New branches started 10 px away from the mouse | They start at the mouse |
| Each link was twice in the page after opening a diagram | Once |
| Dragging a link selected the text of the labels | It does not |

### Before and after

Merging a free target with a free source:
![](images/compare/merge.png)

Moving everything (see the arrow of B):
![](images/compare/move-everything.png)

Rotating everything once:
![](images/compare/rotate-once.png)

Rotating everything 4 times:
![](images/compare/rotate-4-times.png)

Dropping a link sideways:
![](images/compare/enter-sideways.png)

Moving a block that was at 0,0:
![](images/compare/block-at-zero.png)

### Fixes longer than 10 lines, to review with more care

- `Link.enterInputPort`: the segment that enters straight.
- `SelectableManager.moveAllSelectables` and `moveCompleteLinks`: moving several elements.
- `SelectableManager.pasteFromClipboard`: the elements are moved before adding them, not after. It also removes code from `updateFromJson`.
- `JsonManager.checkIfPortInPosition`: the nearest port of the correct type. Shorter than before.
- `LinkInteractionManager.deleteIfNotDragged`: the empty links.

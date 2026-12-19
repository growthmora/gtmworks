# plan-card

- Kind: approved design (no frozen reference under `design-reference*/`: the new-look prototype in
  `design-reference-layout/` that spec #3698 names, Work › Plan with a card open, compared at 1440 and 390 wide, in
  English and dark).
- Issue: #3703. Approved design: #3698.
- Delivered in: the pull request that closes #3703, whose body holds the `## Delivery record`.
- Captures: `design/compare/3703/` (the card as a side peek and open full beside the prototype at 1440, and the card on a
  phone beside the prototype's at 390).
- Motion: the side peek slides in 16 px over the Add-on's `--pb-dur` with `--pb-ease-out`, and fades in alone when
  reduced motion is asked (`card-peek-in`, `card-peek-fade` in `addons/plan-board/public/work-card.css`); open full draws
  no motion.

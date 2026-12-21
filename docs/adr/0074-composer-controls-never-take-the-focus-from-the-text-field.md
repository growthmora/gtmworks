---
status: accepted
date: 2026-12-21
---

# Composer controls never take the focus from the text field

Omar's report of 2026-12-21, built by #3985.

## Context

On a phone with the keyboard open, pressing the composer's microphone made the keyboard drop and rise again and again:
the mic took the focus, and the field was hidden with `display: none` while it recorded, so the field lost the focus, the
keyboard closed, the viewport shrank back and the composer moved under the finger; the recording's end focused the field
again and the keyboard opened. Desktop tests use a mouse, where losing the focus shows nothing.

## Decision

1. **A composer control's press never moves the focus.** The microphone and the recording's cross call `preventDefault`
   on `pointerdown` and `mousedown`, so a field that held the focus keeps it and a phone's keyboard stays as it was. A
   keyboard user still reaches the controls with Tab.
2. **The field is never removed while it records.** The waveform takes its place on screen, but the field stays in the
   page, focused and out of sight (no `display: none`); what is typed into it meanwhile is not kept.
3. **The focus is given back only when it was in the box.** At the recording's end the field is focused only if the
   focus was in the composer as the recording started and is now on one of its controls or on nothing; a press from
   outside the box never opens a phone's keyboard.
4. **A hold is the mic's own.** The mic has `touch-action: none`, no callout and no selection, so a hold or a drag is
   never read as a scroll or a cancel.
5. **Phones are tested with touch.** A composer control that can be pressed with the keyboard open has a phone test
   (390 × 844, touch) that holds the field's focus through the press.

## Considered options

- **Refocus the field after every press.** Rejected: each refocus opens the keyboard again, which is the bounce itself.
- **Make the field `readonly` while it records.** Rejected: iOS closes the keyboard for a read-only field.

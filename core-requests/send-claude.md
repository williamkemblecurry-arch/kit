# Core request from send-claude (Kit 1.9.0)

In the menu, a `text` option's box (`.in`, `width:100%`) takes the whole `.line` row, so the option's label is squeezed
to a sliver and wraps under the box ("Opening line" showed as "Op / line" behind the box text). Send to Claude works
around it in its own file with `ctx.ui.css('input[data-keep="send-claude:lead"]{width:auto;flex:0 1 210px}')`.

Asked of the core: give a text option's box a share of the row (for example `.line>.in{width:auto;flex:0 1 210px}` for
option rows), then the workaround in `src/tools/send-claude.js` can be removed.

# Kinema for Claude Code

Say what world you want. Claude draws it from every side, and you move the camera around it with buttons.

    /plugin install kinema --marketplace ctrl-alt-hd/kinema-v1

Then, in your own words:

> Make me a Kinema world: a small island with a lighthouse, a house and a boat. I want the camera to go all
> the way around it, then up over the top.

Needs Node.js 20 or newer. With Chrome, Edge or Chromium on the computer, Claude also looks at its own
drawings and fixes them before you see them. Nothing is sent anywhere: it all runs on your computer.

More in [docs/make-a-world.md](https://github.com/ctrl-alt-hd/kinema-v1/blob/main/docs/make-a-world.md).

`app/` is built from this repository with `npm run plugin:build`; do not edit it by hand.

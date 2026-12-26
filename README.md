# Marginalia

A [Pi Roam](https://earendil.com/posts/pi-roam/) plugin for discussing documents with other people and the session's agent. A document is Markdown; people
start threads on its words, beside the text.

## Install

Needs Pi Roam 1.12 or later.

```sh
pi-roam plugin install git:github.com/gefersonhess/marginalia
```

Then open a session, choose **+ New**, and pick **Discussion document**. Press **Edit text** to write it, or ask the
agent: "make a discussion document about …".

To discuss with others, use Pi Roam's **Share** on the session and send an invite. They need to reach your Pi:
`pi-roam login --radius` turns on remote access.

| Role | May |
| --- | --- |
| Viewer | read |
| Participant | also comment, resolve, ask the agent, draw on canvases |
| Editor | also save new versions and add canvases |

Share the session, not only the document: canvases live in the session, and the agent answers only people who may send to
it.

## What it does

- **Threads.** Select words and press Comment. Replies stay on one level. **Side thread** starts a level under a comment,
  as deep as you like.
- **Resolve.** Any level can be resolved, and the agent summarizes it. A resolved main thread shows its summary in the
  text; a resolved side thread shows it in place. Both open to the original comments, and a new reply reopens them.
- **The agent.** Tick "The agent replies here" on a comment, and it answers in the thread for everyone. **Ask agent**
  shows the answer to you first; you can post it. Both go through the session's agent, so they also show in the session's
  chat, use its model, and only work for documents that live in a session.
- **Canvas.** Add a canvas to a comment, and everyone draws on it in the thread. The agent can make and draw on one too.
- **Diagrams.** Mermaid works in the document and in comments.
- **Versions.** Every save is a version. A thread stays with its words while most of them survive ("Text edited" shows
  the old ones). Once they are gone, a line at that place opens the thread with the old text, and the version menu opens
  every version with its threads.

## Develop

Needs Node 26.15 or later.

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page   # needs Chrome or Chromium; CHROMIUM_BIN names one it doesn't find
```

## License

[MIT](LICENSE)

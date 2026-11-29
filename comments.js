// Comments on a post. build.js renders the section's empty containers (hidden, so a browser
// without JS shows nothing); this fills them from the site's Worker (worker/api.js) and
// unhides it. Anyone can comment: without an account a comment is a typed name plus plain
// text, marked "unverified"; with one it carries the username and is Markdown, which the
// Worker renders. Voting needs an account.
// Replies nest without limit; the Worker sends a flat list and the tree is built here.
(() => {
  const section = document.querySelector(".comments");
  if (!section) return;
  const accountBar = section.querySelector(".comment-account");
  const compose = section.querySelector(".comment-compose");
  const sortBar = section.querySelector(".comment-sort");
  const list = section.querySelector(".comment-list");
  const path = location.pathname;

  // The caps worker/api.js enforces, as maxlengths and patterns so the browser stops a
  // too-long or malformed value before it is sent.
  const MAX_NAME = 40;
  const MAX_BODY = 5000;
  const USERNAME = "[A-Za-z0-9_\\-]{2,30}";
  const USERNAME_RULE = "2 to 30 letters, digits, _ or -";
  // Replies indent this many levels, then stop, so a long thread still fits a phone.
  const INDENT_CAP = 6;

  // localStorage can be blocked; then nothing is remembered and the form still works.
  const recall = (key) => {
    try {
      return localStorage.getItem(key) || "";
    } catch {
      return "";
    }
  };
  const remember = (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch {}
  };

  // The session is an HttpOnly cookie the Worker sets, which a same-origin fetch sends by
  // itself. A dropped connection resolves to null, so callers only check `res?.ok`.
  const post = (endpoint, body) =>
    fetch(endpoint, { method: "POST", body: JSON.stringify(body) }).catch(() => null);
  const answer = (res) => res.json().catch(() => ({}));

  // Everything a commenter typed goes in through textContent (here, or as a property of
  // `props`), never innerHTML, so it is shown as the characters they typed and can't
  // become markup. That is the whole safety model: keep it. The one exception is
  // commentBody's, for HTML the Worker rendered itself.
  const make = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };
  const button = (text, onClick, className = "comment-link") => {
    const node = make("button", { type: "button", className, textContent: text });
    node.addEventListener("click", onClick);
    return node;
  };
  // role=status makes a screen reader announce the result when the text changes.
  const statusLine = (text = "") =>
    make("p", { className: "comment-status", role: "status", textContent: text });
  const fmtDate = (iso) =>
    new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });

  const TRY_AGAIN = "That didn't work. Try again in a moment.";
  const SLOW_DOWN = "Too many tries. Wait a minute, then try again.";

  let me = null; // {id, username, admin} when logged in
  let comments = []; // flat, as the Worker sends them: {id, parent, name, body, score, vote, ...}
  let sort = "top";
  let panel = ""; // the open account panel: "login", "signup", "password", "username" or none
  let notice = ""; // a line under the account bar, e.g. a login link that didn't work
  let loginToken = ""; // a #login= token waiting for its new account's username
  let anonName = recall("comment-name");
  const collapsed = new Set(); // comment ids whose replies are folded away
  // What is typed into each open form, by form: "top", "reply:<id>", "edit:<id>". Every
  // change of state redraws the section, and this is what keeps a half-written reply
  // through a login, a sort or someone else's post. A reply or edit form is open while its
  // key is here.
  const drafts = new Map();
  // A line to show in a form the next time it is drawn, by the same keys: why a post was
  // held back across the redraw that followed.
  const formNotes = new Map();

  async function loadComments() {
    const data = await fetch(`/api/comments?path=${encodeURIComponent(path)}`)
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null);
    // The form is useful even if the list can't be loaded (and in local dev, where there
    // is no Worker), so a failure keeps what is shown (at first, no comments).
    if (data) ({ me, comments } = data);
  }

  async function refresh() {
    await loadComments();
    render();
  }

  // A login, signup or redeemed link answers {me, ...}. The comments are fetched again
  // because `mine` and `vote` on each one depend on who is asking. Resolves to the answer.
  async function loggedIn(res) {
    const data = await answer(res);
    me = data.me;
    panel = "";
    notice = "";
    await refresh();
    return data;
  }

  function render() {
    renderAccount();
    compose.replaceChildren(composer("top"));
    renderTree();
  }

  // --- account bar ---

  function togglePanel(name) {
    panel = panel === name ? "" : name;
    notice = "";
    renderAccount();
  }

  function renderAccount() {
    const links = make("p", { className: "comment-account-links" });
    if (me) {
      links.append(
        make(
          "span",
          { textContent: "Commenting as " },
          make("strong", { textContent: me.username }),
        ),
        button("Log out", logout),
        button("Set password", () => togglePanel("password")),
      );
    } else {
      links.append(
        button("Log in", () => togglePanel("login")),
        button("Sign up", () => togglePanel("signup")),
      );
    }
    accountBar.replaceChildren(links);
    const open = PANELS[panel];
    if (open) accountBar.append(make("div", { className: "comment-panel" }, ...open()));
    if (notice) accountBar.append(statusLine(notice));
  }

  // A one-line form. `send` gets the fields' values in order and resolves to a message to
  // show under it (an error, or "check your inbox"), or to nothing once it has redrawn.
  function miniForm(fields, label, send) {
    const inputs = fields.map((props) => make("input", { required: true, ...props }));
    const submit = make("button", { type: "submit", textContent: label });
    const status = statusLine();
    const form = make("form", { className: "comment-mini" }, ...inputs, submit, status);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      submit.disabled = true;
      status.textContent = "";
      const message = await send(...inputs.map((input) => input.value));
      submit.disabled = false;
      if (message) status.textContent = message;
    });
    return form;
  }

  const usernameField = (autocomplete) => ({
    name: "username",
    placeholder: "Username",
    ariaLabel: "Username",
    autocomplete,
    pattern: USERNAME,
    title: USERNAME_RULE,
    maxLength: 30,
  });
  const passwordField = (autocomplete, placeholder = "Password") => ({
    name: "password",
    type: "password",
    placeholder,
    ariaLabel: placeholder,
    autocomplete,
    maxLength: 200,
    ...(autocomplete === "new-password" && { minLength: 8 }),
  });
  const emailField = (props = {}) => ({
    name: "email",
    type: "email",
    placeholder: "Email",
    ariaLabel: "Email",
    autocomplete: "email",
    maxLength: 254,
    ...props,
  });

  // Signing in by email is offered under both Log in and Sign up: the link logs into the
  // account with that email, or starts one if there is none.
  const emailLink = () => [
    make("p", {
      className: "comment-hint",
      textContent: "Or skip the password: email me a login link.",
    }),
    miniForm([emailField()], "Email me a link", async (email) => {
      const res = await post("/api/auth/email", { email, path });
      if (res?.ok) return "Sent. The link in it logs you in here for the next 30 minutes.";
      return res?.status === 429 ? SLOW_DOWN : TRY_AGAIN;
    }),
  ];

  const PANELS = {
    login: () => [
      miniForm(
        [
          // Login takes an email in place of the username, so no username pattern here.
          {
            name: "username",
            placeholder: "Username or email",
            ariaLabel: "Username or email",
            autocomplete: "username",
            maxLength: 254,
          },
          passwordField("current-password"),
        ],
        "Log in",
        async (username, password) => {
          const res = await post("/api/auth/login", { username, password });
          if (res?.ok) {
            await loggedIn(res);
            return;
          }
          if (res?.status === 401) return "Wrong username or password.";
          return res?.status === 429 ? SLOW_DOWN : TRY_AGAIN;
        },
      ),
      ...emailLink(),
    ],
    signup: () => [
      miniForm(
        [
          usernameField("username"),
          passwordField("new-password"),
          emailField({ required: false, placeholder: "Email (optional)" }),
        ],
        "Sign up",
        async (username, password, email) => {
          const res = await post("/api/auth/signup", {
            username,
            password,
            email: email || undefined, // undefined: left out of the JSON
            path, // the post the email's confirm link opens
          });
          if (res?.ok) {
            // An email given at signup is attached only once its owner clicks the link
            // the Worker sends to it, so nobody can claim someone else's address.
            const { emailPending } = await loggedIn(res);
            if (emailPending) {
              notice = `Check ${email} for a link to confirm it.`;
              renderAccount();
            }
            return;
          }
          if (res?.status === 409) {
            const { taken } = await answer(res);
            return taken === "email"
              ? "That email already has an account. Log in, or email yourself a login link."
              : "That username is taken.";
          }
          if (res?.status === 403) return "That username is reserved.";
          if (res?.status === 400)
            return `Usernames are ${USERNAME_RULE}; passwords 8 to 200 characters.`;
          return res?.status === 429 ? SLOW_DOWN : TRY_AGAIN;
        },
      ),
      make("p", {
        className: "comment-hint",
        textContent: "Email is optional: it's for login links and password resets.",
      }),
      ...emailLink(),
    ],
    password: () => [
      miniForm([passwordField("new-password", "New password")], "Save", async (password) => {
        const res = await post("/api/auth/password", { password });
        if (!res?.ok) return TRY_AGAIN;
        panel = "";
        notice = "Password set.";
        renderAccount();
      }),
    ],
    // A login link for an email with no account yet: the account is made once it has a name.
    username: () => [
      make("p", {
        className: "comment-hint",
        textContent: "Pick a username to finish logging in.",
      }),
      miniForm([usernameField("username")], "Continue", (username) => redeem(username)),
    ],
  };

  async function logout() {
    const res = await post("/api/auth/logout", {});
    if (!res?.ok) {
      notice = TRY_AGAIN;
      return renderAccount();
    }
    me = null;
    panel = "";
    notice = "";
    await refresh();
  }

  // An emailed login link is this post's URL with #login=<token>. The token rides in the
  // fragment because a fragment never reaches a server log or a mail scanner that
  // prefetches links; it is taken off the URL straight away and redeemed with a POST.
  // Resolves to a message to show, or nothing (logged in, or now asking for a username).
  async function redeem(username) {
    const res = await post("/api/auth/redeem", { token: loginToken, username });
    if (res?.ok) {
      loginToken = "";
      await loggedIn(res);
      return;
    }
    if (res?.status === 409) {
      const { needUsername, taken } = await answer(res);
      if (needUsername) {
        panel = "username";
        return;
      }
      // A link confirming a signup email that another account took in the meantime.
      if (taken === "email") {
        loginToken = "";
        return "That email is already used by another account.";
      }
      if (taken) return "That username is taken. Pick another.";
    }
    if (res?.status === 403) return "That username is reserved. Pick another.";
    if (res?.status === 400) {
      // The username form is no use without a live token, so it closes.
      loginToken = "";
      panel = "";
      notice = "That login link has expired or was already used. Ask for a new one.";
      return renderAccount();
    }
    return res?.status === 429 ? SLOW_DOWN : TRY_AGAIN;
  }

  // --- forms for a comment ---

  // The form for a new top-level comment, or for a reply to `parent`. Logged out it asks
  // for a name and says the comment will show as unverified; logged in the Worker uses the
  // account's name and ignores any typed one, so there is no field for it.
  function composer(key, parent) {
    // Who this form was drawn for, sent as `as`. If the session changed since (logged out
    // or in on another tab), the Worker refuses with 409 rather than post the comment
    // under a name the writer didn't see on the form.
    const as = me ? me.username : null;
    const name = make("input", {
      name: "name",
      maxLength: MAX_NAME,
      placeholder: "Name",
      ariaLabel: "Name",
      autocomplete: "nickname",
      value: anonName,
    });
    name.addEventListener("input", () => (anonName = name.value));
    const body = make("textarea", {
      name: "body",
      maxLength: MAX_BODY,
      rows: parent ? 3 : 4,
      placeholder: parent ? "Reply" : "Leave a comment",
      ariaLabel: parent ? "Reply" : "Comment",
      required: true,
      value: drafts.get(key) || "",
    });
    body.addEventListener("input", () => drafts.set(key, body.value));
    const submit = make("button", { type: "submit", textContent: parent ? "Reply" : "Post" });
    const row = make("div", { className: "comment-form-row" }, submit);
    if (parent) {
      row.append(
        button("Cancel", () => {
          drafts.delete(key);
          renderTree();
        }),
      );
    }
    row.append(
      make("span", {
        className: "comment-hint",
        textContent: me
          ? "Markdown supported."
          : "Posting without an account: plain text, and your comment will be marked unverified.",
      }),
    );
    const status = statusLine(formNotes.get(key));
    formNotes.delete(key);
    const form = make("form", { className: "comment-form" });
    if (!as) form.append(name);
    form.append(body, row, status);

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      submit.disabled = true;
      status.textContent = "";
      const res = await post("/api/comment", {
        path,
        body: body.value,
        parent, // undefined for a top-level comment: left out of the JSON
        name: as ? undefined : name.value,
        as,
      });
      submit.disabled = false;
      if (res?.status === 201) {
        comments.push(await res.json());
        if (!as) remember("comment-name", name.value);
        drafts.delete(key);
        render();
      } else if (res?.status === 409 && (await answer(res)).identity) {
        // Redraw for whoever the session is now; the draft is kept and the form says why.
        drafts.set(key, body.value);
        await loadComments();
        const now = me ? `You're now logged in as ${me.username}` : "You're now logged out";
        formNotes.set(key, `${now}. Check the form and post again.`);
        render();
      } else if (res?.status === 403) {
        // Logged out, the refusal a real reader can hit is a name that is Robbie's or
        // belongs to an account. Logged in, it is a banned account.
        status.textContent = as
          ? "This account can't post comments."
          : "That name is reserved or belongs to an account. Pick another, or log in.";
      } else {
        status.textContent = "That didn't post. Try again in a moment.";
      }
    });
    return form;
  }

  function editor(comment) {
    const key = `edit:${comment.id}`;
    const body = make("textarea", {
      name: "body",
      maxLength: MAX_BODY,
      rows: 4,
      ariaLabel: "Edit comment",
      required: true,
      value: drafts.get(key),
    });
    body.addEventListener("input", () => drafts.set(key, body.value));
    const status = statusLine();
    const form = make(
      "form",
      { className: "comment-form" },
      body,
      make(
        "div",
        { className: "comment-form-row" },
        make("button", { type: "submit", textContent: "Save" }),
        button("Cancel", () => {
          drafts.delete(key);
          renderTree();
        }),
        // Only an account's own comments can be edited, and those are Markdown.
        make("span", { className: "comment-hint", textContent: "Markdown supported." }),
      ),
      status,
    );
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const res = await post("/api/comment/edit", { id: comment.id, body: body.value });
      if (!res?.ok) {
        status.textContent = TRY_AGAIN;
        return;
      }
      Object.assign(comment, await res.json());
      drafts.delete(key);
      renderTree();
    });
    return form;
  }

  // --- the thread ---

  // The flat list as a tree, sorted the same way at every level. Top: score, highest
  // first, ties oldest first. New: newest first. A deleted comment stays, as a "[deleted]"
  // placeholder, only while a reply under it is still up.
  function tree() {
    const nodes = new Map(comments.map((comment) => [comment.id, { comment, children: [] }]));
    const roots = [];
    // A reply whose parent is missing from the list shows at the top level rather than vanishing.
    for (const node of nodes.values())
      (nodes.get(node.comment.parent)?.children ?? roots).push(node);
    const order =
      sort === "new"
        ? (a, b) => b.comment.id - a.comment.id
        : (a, b) => b.comment.score - a.comment.score || a.comment.id - b.comment.id;
    // Children are pruned first, so a deleted comment keeps a child only if that child is
    // live or itself has a live descendant.
    const prune = (level) =>
      level
        .filter((node) => {
          node.children = prune(node.children);
          return !node.comment.deleted || node.children.length > 0;
        })
        .sort(order);
    return prune(roots);
  }

  // Replies under a node that are still up, at any depth: the count on a folded thread.
  const liveReplies = (node) =>
    node.children.reduce(
      (sum, child) => sum + (child.comment.deleted ? 0 : 1) + liveReplies(child),
      0,
    );

  function renderTree() {
    const roots = tree();
    sortBar.hidden = comments.length < 2;
    sortBar.replaceChildren(
      make("span", { textContent: "Sort by" }),
      ...[
        ["top", "Top"],
        ["new", "New"],
      ].map(([value, label]) => {
        const option = button(label, () => {
          sort = value;
          renderTree();
        });
        option.ariaPressed = String(sort === value);
        return option;
      }),
    );
    list.replaceChildren(...roots.map((node) => show(node, 0)));
  }

  function show(node, depth) {
    const { comment } = node;
    const folded = collapsed.has(comment.id);
    const item = make("li", { className: comment.deleted ? "comment comment-deleted" : "comment" });
    const meta = make("div", { className: "comment-meta" });
    if (node.children.length) {
      const count = liveReplies(node);
      const toggle = button(
        folded ? `[+] ${count} ${count === 1 ? "reply" : "replies"}` : "[−]",
        () => {
          if (folded) collapsed.delete(comment.id);
          else collapsed.add(comment.id);
          renderTree();
        },
        "comment-toggle",
      );
      toggle.ariaExpanded = String(!folded);
      meta.append(toggle);
    }
    item.append(meta);

    if (comment.deleted) {
      meta.append(make("span", { className: "comment-name", textContent: "[deleted]" }));
    } else {
      meta.append(make("span", { className: "comment-name", textContent: comment.name }));
      if (!comment.verified) {
        meta.append(
          make("span", {
            className: "comment-tag comment-unverified",
            textContent: "unverified",
            title: "Posted without an account",
          }),
        );
      }
      if (comment.author) {
        meta.append(
          make("span", { className: "comment-tag comment-author", textContent: "author" }),
        );
      }
      meta.append(
        make("time", {
          className: "comment-date",
          dateTime: comment.created,
          textContent: fmtDate(comment.created),
        }),
      );
      if (comment.edited) {
        meta.append(
          make("span", {
            className: "comment-edited",
            textContent: "(edited)",
            title: `Edited ${fmtDate(comment.edited)}`,
          }),
        );
      }
      meta.append(voteWidget(comment));
      if (!folded) {
        const editKey = `edit:${comment.id}`;
        item.append(drafts.has(editKey) ? editor(comment) : commentBody(comment), actions(comment));
        const replyKey = `reply:${comment.id}`;
        if (drafts.has(replyKey)) item.append(composer(replyKey, comment.id));
      }
    }

    if (node.children.length && !folded) {
      // Past the cap, replies stop indenting and sit in the deepest column.
      const className =
        depth < INDENT_CAP ? "comment-children" : "comment-children comment-children-flat";
      item.append(
        make("ol", { className }, ...node.children.map((child) => show(child, depth + 1))),
      );
    }
    return item;
  }

  // An account's comment arrives with `html`: its Markdown, rendered by the Worker with
  // raw HTML switched off (so markup typed into the source comes out escaped) and links
  // marked nofollow. That string was made by our own code, not typed, which is why it is
  // the one thing allowed into innerHTML. Anonymous comments have `html: null` and stay
  // plain text. Never put `body`, or anything else from a commenter, in here.
  function commentBody(comment) {
    if (typeof comment.html !== "string") {
      return make("p", { className: "comment-body", textContent: comment.body });
    }
    const body = make("div", { className: "comment-body comment-markdown" });
    body.innerHTML = comment.html;
    return body;
  }

  function actions(comment) {
    const row = make("div", { className: "comment-actions" });
    const toggleForm = (key, text) => () => {
      if (drafts.has(key)) drafts.delete(key);
      else drafts.set(key, text);
      renderTree();
    };
    row.append(button("Reply", toggleForm(`reply:${comment.id}`, "")));
    if (comment.mine) row.append(button("Edit", toggleForm(`edit:${comment.id}`, comment.body)));
    // Anonymous comments have no owner to check, so only Robbie (an admin) can delete them.
    if (comment.mine || me?.admin) {
      row.append(
        button("Delete", async () => {
          if (!confirm("Delete this comment?")) return;
          const res = await post("/api/comment/delete", { id: comment.id });
          if (!res?.ok) {
            row.append(make("span", { className: "comment-status", textContent: TRY_AGAIN }));
            return;
          }
          // The Worker soft-deletes: replies under it stay up.
          Object.assign(comment, { deleted: true, name: "", body: "", html: null });
          renderTree();
        }),
      );
    }
    return row;
  }

  // ▲ score ▼. Voting needs an account and isn't allowed on your own comment, which shows
  // only its score. A vote shows at once and is undone if the Worker refuses it.
  function voteWidget(comment) {
    const widget = make("span", { className: "comment-vote" });
    const score = make("span", { className: "comment-score" });
    if (comment.mine) {
      score.textContent = String(comment.score);
      widget.append(score);
      return widget;
    }
    const up = button("▲", () => vote(1), "comment-vote-up");
    const down = button("▼", () => vote(-1), "comment-vote-down");
    up.ariaLabel = "Upvote";
    down.ariaLabel = "Downvote";
    const paint = () => {
      score.textContent = String(comment.score);
      up.ariaPressed = String(comment.vote === 1);
      down.ariaPressed = String(comment.vote === -1);
    };
    if (!me) {
      // The title is on the widget too: some browsers show no tooltip on a disabled button.
      widget.title = up.title = down.title = "Log in to vote";
      up.disabled = down.disabled = true;
    }
    let pending = false;
    async function vote(value) {
      if (pending) return;
      const before = { score: comment.score, vote: comment.vote };
      const next = comment.vote === value ? 0 : value; // clicking your vote again takes it back
      comment.score += next - comment.vote;
      comment.vote = next;
      paint();
      pending = true;
      const res = await post("/api/vote", { id: comment.id, value: next });
      pending = false;
      // The Worker's score also counts votes cast since the page loaded.
      const counted = res?.ok ? (await answer(res)).score : undefined;
      if (typeof counted === "number") comment.score = counted;
      else if (!res?.ok) Object.assign(comment, before);
      paint();
    }
    paint();
    widget.append(up, score, down);
    return widget;
  }

  // --- start ---

  const LOGIN_HASH = "#login=";
  const arrivedByLink = location.hash.startsWith(LOGIN_HASH);
  if (arrivedByLink) {
    loginToken = decodeURIComponent(location.hash.slice(LOGIN_HASH.length));
    history.replaceState(null, "", path + location.search);
  }
  (async () => {
    if (loginToken) notice = (await redeem()) || notice;
    if (!me) await refresh(); // a redeemed link already refreshed
    section.hidden = false;
    // A link to #comments (the notification email's) or a login link found nothing to
    // scroll to while the section was hidden.
    if (arrivedByLink || location.hash === "#comments") section.scrollIntoView();
  })();
})();

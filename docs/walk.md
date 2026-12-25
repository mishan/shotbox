# Walks

`shotbox walk` takes one list of steps in each target's browser
([targets.md](targets.md)), one target after another, and makes one page of
how it went, with a picture after every step.

```sh
shotbox walk sign-in.toml --on phone --on desk --out report
```

```toml
site = "http://localhost:8000"

[[step]]
name = "Open the sign-in page"
go = "/login"
see = "Welcome back"

[[step]]
name = "Sign in"
type = { secret = "TEST_PASSWORD" }
into = "Password"
press = "Enter"
see = "Your account"

[[step]]
name = "Open the menu"
tap = { css = "#menu" }

[[step]]
name = "Read the help"
apart = true
go = "/help"
see = "How can we help?"
```

A step has a name and does one or more of these, in this order:

| | |
| --- | --- |
| `go` | opens a path of the site |
| `tap` | presses the one visible thing with that text or accessible name, or `{ css = "SELECTOR" }` |
| `type`, `into` | types into the field with that name or selector |
| `press` | presses a key, such as `Enter`, `Tab` or `ArrowDown` |
| `see` | waits for words on the page |

Case and spacing don't count in words. `within` is how many seconds `go`,
finding things and `see` each get (default 10). A `localhost` site is lent to the
target by its port; for any other, the target is given the internet.

## Results

A step works, is broken, or is not tried. After a broken one the rest of that
target's aren't tried, but for a step with `apart = true`, which starts from
its own `go`. A target that can't start has none tried.

`--out` is a new or empty folder. `index.html` in it needs no server or
script, and `results.json` holds the same. The exit status is 0 if all
works, 1 if anything is broken, and 2 if anything wasn't tried for another
reason, or the walk itself is wrong.

## Secrets

`type = { secret = "NAME" }` types what the variable `NAME` holds, and only
into a password field. Its value is replaced by `[NAME]` in all that's told.
No picture is taken of a page that shows it as text, and that step is broken.
What a page draws on a canvas, shows in another site's frame or shows only
for the moment the picture is taken isn't seen, so use a test account's.

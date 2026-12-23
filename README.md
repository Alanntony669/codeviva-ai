# CodeViva AI

Practice a timed technical interview on a public GitHub repository. Follow the highlighted code, type or dictate your answers, then review your score and download a Markdown study sheet. The dashboard tracks completed interviews and links to past reports.

Built with Next.js App Router, TypeScript, Tailwind CSS, Lucide, Octokit, Google GenAI and Supabase.

## Open the demo

Use **Node.js 22.13 or later** with the built-in `node:sqlite` module and npm. From the directory containing `package.json`, run

```sh
npm ci
npm run dev -- --hostname 127.0.0.1
```

Open [the interactive demo](http://127.0.0.1:3000/demo). If Next.js picks a different port, append `/demo` to the address it prints. On Windows, use `npm.cmd` for both commands if PowerShell blocks npm scripts.

To try a real codebase without a demo account, [practice on CodeViva itself](http://127.0.0.1:3000/new?repo=Alanntony669/codeviva-ai) or paste the root URL of another public GitHub repository into **New viva**. No keys are required for local practice. Configure the providers below for Gemini grading and Supabase accounts.

1. Explore Alex Morgan’s dashboard and open one of seven example reports. All answers and scores in this preview are sample data.
2. Choose **New viva**, **Try sample repo**, then **Start sample viva**. Taskflow is a bundled TypeScript project with questions for all three difficulty levels. The demo and sample require no credentials.
3. Choose **Exit demo** to return to your previous guest or account history. The preview has a separate session store and a read-only profile. New interviews you start in the preview stay there.

## Pages

| Route | What you can do |
| --- | --- |
| [`/`](http://127.0.0.1:3000/) | Check dashboard progress and open recent sessions. |
| [`/demo`](http://127.0.0.1:3000/demo) | Explore the example dashboard and graded interviews. |
| [`/signup`](http://127.0.0.1:3000/signup) and [`/login`](http://127.0.0.1:3000/login) | Create an account or sign in. |
| [`/profile`](http://127.0.0.1:3000/profile) | Update your display name, preferred difficulty and default question count after signing in. |
| [`/new`](http://127.0.0.1:3000/new) | Choose a public GitHub repository or Taskflow, a level and either 5 or 10 questions. |
| [`/connections`](http://127.0.0.1:3000/connections) | Check GitHub limits, Gemini model access and Supabase setup on an opted-in local server. |
| [`/history`](http://127.0.0.1:3000/history) | Resume an interview or open a report from your 50 most recent sessions. |
| `/viva/[sessionId]` | Answer timed questions and ask Viva for hints. |
| `/report/[sessionId]` | Review category scores, missed points and model answers, then download the study sheet. |

## Accounts and saved work

**Local account.** With Supabase disabled, open **Create account** on localhost. Enter a name, email address and password of 8–128 characters. Local signup signs you in immediately and does not verify email ownership. Use a unique test password. New profiles start with College Viva and 5 questions. Changes in **My profile** apply to future interviews.

The server creates `.codeviva/local.sqlite` in its working directory on first use. It stores account details, salted scrypt password hashes, login token digests, interview answers and reports. Accounts and reports survive a restart when you keep this directory. Login cookies are HttpOnly and expire after 30 days. Keep the directory private and exclude it from releases, source control and public file serving.

Keep local account mode bound to the loopback interface. The application checks the Host header for `localhost`, `127.0.0.1` or `[::1]`. Account requests with an Origin header must match the host and port. Use the same address throughout a session, since browsers separate cookies for `localhost` and `127.0.0.1`. Use Supabase for a hosted deployment.

**Guest.** Open the dashboard or **New viva** without signing in. Guest sessions and demo sessions use separate HttpOnly cookies and separate in-memory stores. Each store holds up to 256 sessions per process. Entries expire after 24 hours, can be evicted earlier if the store fills, and disappear on server restart. Guest sessions remain separate after signup. Sign in before starting a viva you want to keep.

**Supabase account.** Configure Supabase as described below to use email authentication and PostgreSQL. Switching the account provider does not migrate local users or interviews. The choice of account storage is independent of the AI configuration.

## Interview modes

| Setting | Repository questions and scoring | Ask Viva |
| --- | --- | --- |
| No API key | Public GitHub source patterns and approximate keyword scoring | Setup help, targeted hints and report guidance |
| Gemini key | Gemini generates questions and evaluates completed interviews | Conversational help, code hints and feedback review |
| Taskflow sample | Curated questions and local scoring with or without a key | Uses Gemini if configured, otherwise prepared hints |

Local prompts and keyword scores are practice aids. They can miss correct paraphrases or reward the right words in an incorrect explanation. A local run stays local for grading if a key is added later. A configured provider error is shown for retry.

## Enable Gemini, GitHub and Supabase

Copy `.env.example` to `.env.local` in the project root. For a local setup, set `CODEVIVA_LOCAL_SETUP=1` before starting the server and bind it to `127.0.0.1`. Open **Connections** and choose **Check connections** after saving changes. Local setup reads the file at runtime. Reload any other open app tabs, especially after switching Supabase projects. Leave the option off on a hosted server and restart it after setting environment variables.

The check looks up the configured model, checks GitHub quota and requests zero database rows with each Supabase key. It never generates content, creates accounts or writes session data. Verify generation and persistence by starting a new viva while signed in, submitting the answers, then signing in again and opening **Session history**.

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Server-side [Google AI Studio API key](https://aistudio.google.com/apikey) for live analysis, grading and tutoring |
| `GEMINI_MODEL` | Defaults to [gemini-helium](https://aistudio.google.com/docs/models/gemini-helium) |
| `GITHUB_TOKEN` | Optional read-only token for higher API limits. Private repositories remain disabled. |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase browser anon or publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only role or secret key for protected database access |

Keep secrets in the server environment. Only the two `NEXT_PUBLIC_` variables are browser settings.

### Set up Supabase accounts

1. Run [supabase/schema.sql](supabase/schema.sql) in the SQL editor of a new Supabase project. The local **Connections** page also has a **Copy SQL** button.
2. Enable email and password authentication. Set the Auth Site URL to the exact application origin, including scheme, hostname and port. For the commands above, use `http://127.0.0.1:3000`. Configure the allowed confirmation redirects for that origin.
3. Set all three Supabase variables in `.env.local`. Use the project URL ending in `.supabase.co` and the publishable and secret [API keys](https://supabase.com/docs/guides/getting-started/api-keys). The server also accepts the legacy anon and service_role pair. Keep all three blank to use local accounts.
4. Check the connections or restart the server. Open `/signup`. If email confirmation is enabled, follow the email link in the same browser. The redirect must match the running address exactly, such as `http://127.0.0.1:3147/` if using port 3147. Use `/login` if the link opened in another browser.

The database denies direct access from browser roles. Next.js verifies the Supabase user and scopes server queries to the owner. Server-side payloads include grading keys, which are removed from responses to the browser. Session revision checks protect against stale writes from a second tab.

## How it works

1. `POST /api/analyze` accepts `repoUrl`, `difficulty` and `questionCount`. Set `sample` to true with an empty URL for the bundled session. The response contains a session ID. Send `Accept: application/x-ndjson` to receive progress events and the final result. Keep the response cookies for subsequent calls.
2. Octokit verifies public visibility, reads the default branch's recursive Git tree and retrieves selected blobs by SHA. It skips dependency folders, lockfiles, generated outputs, CSS, binaries and common secret paths. It samples up to 14 files, 60,000 source characters and 600 paths. This is a partial view of large projects. Code from repositories is never executed.
3. When enabled, Gemini receives the filtered tree and selected excerpts. Zod checks structured responses. Every model-proposed snippet must match a contiguous excerpt from a sampled file. Original indentation and line numbers come from GitHub.
4. `GET /api/sessions` lists history. `GET /api/sessions/[id]` returns a public session. POST `{"start":true}` to the same URL to start or resume, then submit answers as `{"questionId":"q1","text":"…","timedOut":false}` using the actual question ID. Each submission advances the server clock. College, Junior and Senior allow 90, 120 and 180 seconds per question. Skips count as zero. A late answer beyond the five-second network grace period is recorded as empty.
5. `POST /api/evaluate` accepts only `{"sessionId":"…"}`. Grading uses saved responses and hidden key points. Readiness is the rounded mean of all question scores. Each category is averaged independently. Completed reports are reusable without another model call.
6. `POST /api/assistant` accepts up to ten messages and optional session and question IDs. It gets the current public snippet during a viva. During review it can use the selected question's feedback and submitted answer. It never receives the private grading checklist.

Voice input uses the browser Web Speech API. Use a supported browser on localhost or HTTPS and allow the microphone when prompted. Your browser may use its own speech service. Check the transcript before submitting. Typed answers work in all modes.

## Verification and production

```sh
npm run typecheck
npm test
npm run build
npm start -- --hostname 127.0.0.1
```

Stop the development server before building. The production commands above start a local preview. The tests use local fixtures and mocked network responses, including the real Google and Supabase SDKs with a mocked HTTP transport. They do not require credentials.

For public hosting, use Supabase, HTTPS, shared rate limits and spending controls in front of paid endpoints. The built-in throttling is process-local. Allow only trusted proxies to set forwarded headers and preserve the original host. Allow streaming and time for GitHub and model requests. Guest and demo sessions need a single persistent Node process or shared storage across replicas. Sessions contain excerpts, answers and feedback. Review data retention, provider terms and code-sharing permissions before connecting a project.

The workspace uses an original [garden painting](ARTWORK.md) as its backdrop.

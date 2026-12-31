# Step 32 - Workspace knowledge base and RAG

## Try it locally

1. Sign in as an owner or admin and open **Knowledge base > New article**. Enter an article or import a UTF-8 TXT or Markdown file into the empty editor. Imports are plain text. The original file is never uploaded.
2. For a demo, set the title to **Invoice downloads** and enter **Open Billing and choose Download invoice to get a receipt.** Save a draft first. An agent cannot see it.
3. Open the draft, choose **Edit article > Publish article** and ask **How can I download my invoice?** Expand the source to check its article revision and passage number.
4. Open a relevant ticket and choose **Suggest reply**. Inspect the sources, then choose **Use draft** and review the text. Only the text you send appears in the customer conversation.
5. Move the article to drafts to remove it from retrieval. Deletion asks for confirmation.

Any active workspace staff member can read and search published content. Only owners and admins manage articles or read drafts. Customers have no direct knowledge API access. The optional [support chatbot](CHAT.md) can answer visitors from published articles explicitly marked for public chat. Publish only customer-safe guidance. The feature does not index conversations, uploaded ticket files or private notes.

## Retrieval modes

The default `KNOWLEDGE_PROVIDER=local` requires no keys. Articles are split into passages of up to 800 characters with paragraph and sentence boundaries preferred. MongoDB stores unique normalized words alongside each passage in the article document. Local matching uses query coverage and cosine similarity over sparse binary word vectors. It returns a matching excerpt verbatim. This mode does not run a language model. It works best with shared vocabulary.

To enable OpenAI, configure the private server environment, then restart the backend.

```dotenv
KNOWLEDGE_PROVIDER=openai
OPENAI_API_KEY=
```

Supply the API key on the server only. Use this setting only for content approved for external processing. It controls knowledge retrieval and generation separately from the existing REPLY_PROVIDER setting. Changing REPLY_PROVIDER alone does not enable sharing articles. Knowledge generation uses the existing OPENAI_REPLY_MODEL setting.

In OpenAI mode, publishing sends title and passage text for embedding. Reopen and update previously published articles to build their semantic index. An indexing failure keeps a local index, and saving again retries embedding. The UI shows the index type. Queries may send question text or the latest public customer message, falling back to the ticket subject and description. Common secrets and contact details are masked on a best-effort basis. No automatic redaction covers every sensitive value.

The API combines lexical scores with cosine similarity on 256-dimensional text-embedding-3-small vectors. It streams the current workspace's published documents and keeps up to three passages, with at most two per article. This is exact application-side vector search suited to small collections. For large collections consider an indexed vector backend with a workspace and publication prefilter.

For matching evidence the Responses API receives the question and numbered passages. The server checks citation numbers, resolves them to actual excerpts, and rechecks article revisions. A provider error or invalid citations fall back to an excerpt. If no supporting answer is found, the knowledge page reports that result. Ticket suggestions can still use the existing Step 19 flow with no knowledge citations. A valid citation does not prove every generated claim. Check the passages before sending.

## API

Use a staff Bearer token. All paths below are relative to `/api/organizations/:organizationId/knowledge`.

| Method and path | Operation |
| --- | --- |
| GET / | Search titles and content with q, status and page. Each page has up to ten articles. |
| GET /:articleId | Read the article and its revision |
| POST / | Create with title, body and status (draft or published) |
| PUT /:articleId | Replace with title, body, status and current revision |
| DELETE /:articleId | Delete using the current revision in the JSON body |
| POST /ask | Ask with a question of 2 to 800 characters |

Titles have a 140-character limit and bodies have a 20,000-character limit. The import control accepts files up to 80,000 bytes. Updates replace the index and article together. A conflicting revision returns 409. Only the server selects sources, workspace and model.

## Checks

From the server folder, run `npm run build` and `npm test`. With mongod on PATH, run `npm run test:db`. The integration test uses a disposable database and simulates embeddings and generation, including provider errors, bad citations, private drafts and changes during generation. No real OpenAI requests are needed.

# Step 30 - Ticket attachments

In a ticket conversation, choose **Attach files** under Reply or Internal note. Select up to three PNG, JPEG, WebP, PDF or UTF-8 TXT files. Each file may be up to 5 MiB, with a 10 MiB total per message. You can send files without a caption. Reply and note drafts keep their files separate. A staff reply with only a file counts toward the first reply SLA.

## Storage

The default is MongoDB. With this setting, file data lives inside the message document and is excluded from normal reads. This works with the same database as the rest of the app.

To use Cloudinary for new uploads, add these settings to the server's private .env file, supply the values from your Cloudinary product environment and restart the backend.

```dotenv
ATTACHMENT_STORAGE=cloudinary
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
```

Keep secrets out of client settings, Git and screenshots. The server checks for missing values on startup. It signs uploads to the Cloudinary raw API, assigns random names, and requests authenticated delivery. The original filename stays in MongoDB. The browser receives a message ID and attachment metadata. On each download the server authorizes the request, then retrieves and returns the file. No signed Cloudinary URL goes to the browser.

Changing the setting affects new messages only. Keep the original Cloudinary account and credentials available to read earlier cloud files. A failed cloud upload returns an error and triggers best-effort removal of that batch. There is no automatic switch to database storage. Check server logs for cleanup failures. An interrupted process may leave orphaned cloud assets.

## REST API

Use the staff and customer base paths and Bearer tokens from [CONVERSATIONS.md](CONVERSATIONS.md).

- POST `/:ticketId/messages` for replies, or POST `/:ticketId/notes` for staff notes. In Postman select Body > form-data. Add one File field named `attachments` for each file and an optional Text field called `body` of up to 5,000 characters. Let the client set the multipart boundary.
- The response contains `data.message.attachments`, an array with `id`, `name`, `mime` and `size` in bytes. History and live events return the same metadata. Text-only JSON requests and Socket.IO posts still work.
- GET `/:ticketId/messages/:messageId/attachments/:attachmentId` with the same authorization. Use this path for both replies and notes. Customer requests for internal-note files return 404. Closing a ticket blocks new uploads and preserves authorized reads.

## Verification

From the server directory, with mongod on PATH, run the following command.

```sh
node --import tsx --import ./test/setup-env.ts --test test/attachment.integration.ts
```

The test uses disposable MongoDB data and simulates Cloudinary over HTTP. For a live account check, enable Cloudinary, upload a non-sensitive screenshot and a sample PDF, then download both as the requester. Verify account delivery settings if a PDF is blocked. Add an internal note as a staff member and check that the requester cannot see its attachment even after refreshing.

File extension, MIME and signature checks are basic validation. They do not detect malware or fully decode files. Before accepting public uploads at scale, add malware scanning, storage quotas and retention rules. Ensure the reverse proxy allows the multipart request size including the 64 KiB overhead allowance.

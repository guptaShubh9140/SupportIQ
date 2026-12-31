import { useState } from "react";
import { CircleCheck, Star } from "lucide-react";
import { Button, Card } from "../components/ui";
import { useAction } from "../workspaces/Actions";
import type { ConversationApi, Receipt, Submission } from "./conversation";
import "./feedback.css";

const labels = ["Very dissatisfied", "Dissatisfied", "Neutral", "Satisfied", "Very satisfied"];

export function RatingForm({ ticket, api, refresh }: { ticket: Submission; api: ConversationApi; refresh: () => void }) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [saved, setSaved] = useState<Receipt>();
  const action = useAction();
  const receipt = ticket.feedback ?? saved;
  if (receipt) return <Card className="cs-card cs-receipt">
    <CircleCheck size={22} color="var(--purple)"/>
    <div role="status"><h2>Thanks for your feedback</h2>
      <p>You rated this request {receipt.rating} out of 5.</p>
      {receipt.comment && <p className="cs-quote">{receipt.comment}</p>}
    </div>
  </Card>;
  if (!ticket.canRate) return null;
  return <Card className="cs-card">
    <form onSubmit={e => {
      e.preventDefault();
      if (!rating) return;
      void action.run(async () => {
        const result = await api.rate(rating, comment);
        setSaved(result.feedback);
        refresh();
      });
    }}>
      <fieldset disabled={action.busy}>
        <legend>How satisfied are you with the support you received?</legend>
        <div className="cs-stars">
          {labels.map((label, i) => <label key={label} title={label}>
            <input type="radio" name="rating" value={i + 1} checked={rating === i + 1}
              aria-label={(i + 1) + " out of 5, " + label} onChange={() => setRating(i + 1)} required/>
            <Star size={29} className={i < rating ? "cs-filled" : ""} aria-hidden="true"/>
          </label>)}
          <span aria-live="polite">{labels[rating - 1] ?? "Choose a rating"}</span>
        </div>
        {rating > 0 && <>
          <label className="cs-comment">Comments (optional)
            <textarea value={comment} rows={3} maxLength={1000} onChange={e => setComment(e.target.value)}
              placeholder="What went well? What could we improve?" className="field"/>
          </label>
          <div className="cs-row">
            <p>Workspace managers can see your feedback. You can submit it once.</p>
            <Button type="submit" variant="primary">{action.busy ? "Sending..." : "Submit feedback"}</Button>
          </div>
        </>}
      </fieldset>
      {action.error && <div role="alert" className="ws-error">{action.error}
        <Button variant="link" onClick={refresh}>Refresh request</Button></div>}
    </form>
  </Card>;
}

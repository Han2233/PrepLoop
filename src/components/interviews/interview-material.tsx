export function InterviewMaterial({ text }: { text: string }) {
  return (
    <aside aria-label="面试材料" className="bg-muted rounded-item grid content-start gap-2 p-4">
      <h3 className="text-caption font-semibold">面试材料</h3>
      <p className="text-body wrap-anywhere whitespace-pre-wrap">{text}</p>
    </aside>
  );
}

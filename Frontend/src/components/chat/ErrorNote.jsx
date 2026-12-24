import { CircleAlert } from "lucide-react";

const ErrorNote = ({ children }) =>
  children ? (
    <p role="alert" className="mb-3 flex items-start gap-2 rounded-2xl border border-ink px-3 py-2 text-sm font-medium">
      <CircleAlert className="mt-0.5 size-4 shrink-0" />
      {children}
    </p>
  ) : null;

export default ErrorNote;

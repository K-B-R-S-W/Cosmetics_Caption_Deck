import { notFound } from "next/navigation";
import { ErrorProbe } from "./ErrorProbe";

export default function ErrorProbePage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <ErrorProbe />;
}

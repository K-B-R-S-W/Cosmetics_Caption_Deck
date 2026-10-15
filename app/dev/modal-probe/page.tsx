import { notFound } from "next/navigation";
import { ModalProbe } from "./ModalProbe";

export default function ModalProbePage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <ModalProbe />;
}

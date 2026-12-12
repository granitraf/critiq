"use server";

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/current-user";
import { createDocument } from "./store";

export async function createDocumentAction() {
  const user = await getCurrentUser();
  const doc = await createDocument(user.id);
  redirect(`/d/${doc.id}`);
}

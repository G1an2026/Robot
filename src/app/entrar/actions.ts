"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export async function enterAs(formData: FormData) {
  const key = String(formData.get("person") ?? "");
  (await cookies()).set("seat_session", key, { httpOnly: true, sameSite: "lax", path: "/" });
  redirect("/");
}

import { AccountForm } from "@/components/account-form";
import { settings } from "@/lib/server/settings";
export default function Signup() {
  return <AccountForm signup local={!settings().supabaseUrl} />;
}

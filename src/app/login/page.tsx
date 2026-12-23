import { AccountForm } from "@/components/account-form";
import { settings } from "@/lib/server/settings";
export default function Login() {
  return <AccountForm signup={false} local={!settings().supabaseUrl} />;
}

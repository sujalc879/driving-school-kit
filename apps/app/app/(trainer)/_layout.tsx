import { Ready, RoleGuard } from "../../src/auth/guards";

export default function Layout() {
  return (
    <Ready>
      <RoleGuard requiredRole="trainer" />
    </Ready>
  );
}

import { Ready, RoleGuard } from "../../src/auth/guards";
import { AccessBanner } from "../../src/owner/access-banner";
import { PageNotice } from "../../src/ui/forms";

export default function Layout() {
  return (
    <Ready>
      <PageNotice value={<AccessBanner />}>
        <RoleGuard requiredRole="owner" />
      </PageNotice>
    </Ready>
  );
}

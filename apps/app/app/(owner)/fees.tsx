import type { Period } from "@ds/shared/contract";
import { useState } from "react";
import { useSettings } from "../../src/api/hooks/owner";
import { useAuth } from "../../src/auth/context";
import { PeriodPicker, periodFor } from "../../src/owner/fees/period-picker";
import { Report } from "../../src/owner/fees/report";
import { OwnerPage } from "../../src/owner/ui";

export default function Fees() {
  const settings = useSettings();
  const { sessions } = useAuth();
  return (
    <OwnerPage title="Fee collection" wide>
      {settings.data && !settings.error && (
        <Collection key={sessions.identity} today={settings.data.today} />
      )}
    </OwnerPage>
  );
}

function Collection({ today }: { today: string }) {
  const [selected, setSelected] = useState<Period>();
  const selection = selected ?? periodFor(today, "monthly");
  return (
    <>
      <PeriodPicker selection={selection} today={today} choose={setSelected} />
      <Report key={`${selection.view}-${selection.period}`} selection={selection} />
    </>
  );
}

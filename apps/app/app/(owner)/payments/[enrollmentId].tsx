import { useLocalSearchParams } from "expo-router";
import { ApiError } from "../../../src/api/client";
import { useSettings } from "../../../src/api/hooks/owner";
import { usePayments } from "../../../src/api/hooks/payments";
import { PaymentHistory } from "../../../src/owner/payment-history";
import { More, OwnerPage, State } from "../../../src/owner/ui";
import { Button } from "../../../src/ui/forms";

export default function Payments() {
  const { enrollmentId, record } = useLocalSearchParams<{
    enrollmentId: string;
    record?: string;
  }>();
  const history = usePayments(enrollmentId);
  const settings = useSettings();
  const page = history.data?.pages[0];
  // A transient refresh failure must not discard a submission awaiting confirmation.
  const denied = [history.error, settings.error].some(
    (error) => error instanceof ApiError && [401, 403, 404, 426].includes(error.status),
  );
  return (
    <OwnerPage title="Payments">
      <State query={history} />
      {page && !denied && (
        <>
          <PaymentHistory
            key={enrollmentId}
            page={page}
            items={history.data?.pages.flatMap((p) => p.items) ?? []}
            enrollmentId={enrollmentId}
            record={record === "yes"}
            readOnly={page.readOnly || !!settings.data?.readOnly}
            refreshing={history.isFetching}
          />
          <More query={history} label="payments" />
        </>
      )}
      <Button
        secondary
        label="Refresh payments"
        disabled={history.isFetching}
        onPress={() => void history.refetch()}
      />
    </OwnerPage>
  );
}

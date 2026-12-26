import { ownerIdSchema } from "@ds/shared/contract";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useChecklist, useClassroom } from "../api/hooks/trainer";
import { State } from "../owner/ui";
import { Notice, Page } from "../ui/forms";
import { ChangeForm } from "./change-form";
import { Back, ReadOnlyNotice } from "./common";

export default function Reschedule() {
  const { enrollmentId, sessionId } = useLocalSearchParams<{
    enrollmentId: string;
    sessionId: string;
  }>();
  const owner = useClassroom().role === "owner";
  return (
    <Page title="Reschedule" before={<Back owner={owner} />}>
      {[enrollmentId, sessionId].every((id) => ownerIdSchema.safeParse({ id }).success) ? (
        <Editor id={enrollmentId} sessionId={sessionId} owner={owner} />
      ) : (
        <Notice message="Invalid class" />
      )}
    </Page>
  );
}
function Editor({ id, sessionId, owner }: { id: string; sessionId: string; owner: boolean }) {
  const router = useRouter();
  const query = useChecklist(id);
  const item = query.data?.sessions.find((s) => s.sessionId === sessionId);
  if (!query.data || query.error) return <State query={query} />;
  if (query.data.readOnly) return <ReadOnlyNotice owner={owner} />;
  if (item?.status !== "scheduled") return <Notice message="This class is no longer scheduled." />;
  return (
    <ChangeForm
      key={item.sessionId + item.startsAt}
      item={item}
      close={() =>
        router.canGoBack()
          ? router.back()
          : router.replace(owner ? "/(owner)/schedule" : "/(trainer)/today")
      }
    />
  );
}

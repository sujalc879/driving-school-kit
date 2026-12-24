import { useEffect, useState } from "react";
import { useOwnerTest, useWhatsapp } from "../../../src/api/hooks/whatsapp";
import { OwnerPage, State } from "../../../src/owner/ui";
import { Connect } from "../../../src/owner/whatsapp/connect";
import { Connection, OwnerTest } from "../../../src/owner/whatsapp/connection";
import { Button } from "../../../src/ui/forms";

export default function WhatsappSettings() {
  const test = useOwnerTest();
  const whatsapp = useWhatsapp(!!test.challenge);
  const { data } = whatsapp;
  const [changing, setChanging] = useState(false);
  const status = data?.status;
  const { clear } = test;
  useEffect(() => {
    if (data?.test === "passed") clear();
  }, [data?.test, clear]);
  const connected = status === "connected" || status === "action_needed";
  const settingUp =
    data?.reason === "setup_in_progress" || (status === "connecting" && !data?.displayPhone);
  return (
    <OwnerPage title="WhatsApp">
      <State query={whatsapp} />
      {data && (
        <>
          <Connection state={data} />
          {data.displayPhone && !settingUp && <OwnerTest state={data} test={test} />}
          {!settingUp &&
            (data.displayPhone && !changing ? (
              <Button
                secondary
                label={connected ? "Reconnect or change number" : "Start over"}
                onPress={() => setChanging(true)}
              />
            ) : (
              <Connect state={data} onSubmitted={() => setChanging(false)} />
            ))}
        </>
      )}
      <Button
        secondary
        label="Refresh status"
        disabled={whatsapp.isFetching}
        onPress={() => void whatsapp.refetch()}
      />
    </OwnerPage>
  );
}

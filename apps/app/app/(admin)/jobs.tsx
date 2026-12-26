import { type JobQueue, jobQueueSchema } from "@ds/shared/contract";
import { useState } from "react";
import { Text, View } from "react-native";
import { queueLabel, taskLabel, when } from "../../src/admin/labels";
import { AdminPage } from "../../src/admin/page";
import { useFailedJobs } from "../../src/api/hooks/admin";
import { Choices, State, ui } from "../../src/owner/ui";
import { Button, styles } from "../../src/ui/forms";

export default function FailedJobs() {
  const [{ queue, page }, show] = useState<{ queue: JobQueue; page: number }>({
    queue: "whatsapp",
    page: 0,
  });
  const jobs = useFailedJobs(queue, page);
  const { data } = jobs;
  const names = jobQueueSchema.options.map((id) => ({
    id,
    name: data ? `${queueLabel[id]} (${data.counts[id]})` : queueLabel[id],
  }));
  return (
    <AdminPage title="Failed jobs">
      <Text style={styles.text}>
        These jobs used up their tries. The record behind each one says what went wrong. Nothing can
        be run again from here.
      </Text>
      <Choices
        label="Queue"
        options={names}
        selected={queue}
        change={(id) => show({ queue: jobQueueSchema.parse(id), page: 0 })}
      />
      <State query={{ ...jobs, data: data?.items }} empty="No failed jobs here." />
      {data?.items.map((job) => (
        <View key={job.id} style={styles.card}>
          <Text style={styles.label}>
            {taskLabel[job.task]}
            {job.schoolName ? ` · ${job.schoolName}` : ""}
          </Text>
          <Text style={ui.muted}>
            {job.failedAt ? `${when(job.failedAt)} · ` : ""}
            {job.tries === 1 ? "1 try" : `${job.tries} tries`}
          </Text>
          {job.recordId && (
            <Text selectable style={ui.muted}>
              Record {job.recordId}
            </Text>
          )}
        </View>
      ))}
      <View style={styles.row}>
        {page > 0 && (
          <Button secondary label="Newer jobs" onPress={() => show({ queue, page: page - 1 })} />
        )}
        {data?.nextPage != null && (
          <Button secondary label="Older jobs" onPress={() => show({ queue, page: page + 1 })} />
        )}
        <Button
          secondary
          label="Refresh"
          disabled={jobs.isFetching}
          onPress={() => void jobs.refetch()}
        />
      </View>
    </AdminPage>
  );
}

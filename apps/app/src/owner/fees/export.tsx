import { formatDate, formatTime, istDate } from "@ds/shared";
import type { Format, Period } from "@ds/shared/contract";
import { Platform, Text, View } from "react-native";
import { useSupport } from "../../admin/support";
import { useReportExport } from "../../api/hooks/fee-reports";
import { Button, Notice, styles } from "../../ui/forms";
import { ui } from "../ui";

const names = { xlsx: "Excel", pdf: "PDF" };

export function localTimestamp(instant: string) {
  return `${formatDate(istDate(new Date(instant)))} · ${formatTime(instant)} IST`;
}

export function ExportActions({ selection }: { selection: Period }) {
  const { create, download, request, file, query, error, disabled } = useReportExport(selection);
  const support = useSupport();
  const verb = Platform.OS === "web" ? "Download" : "Share";
  const waiting = file?.status === "pending";
  function start(format: Format) {
    return (
      <Button
        secondary
        label={`Export ${names[format]}`}
        disabled={disabled || waiting}
        onPress={() => create(format)}
      />
    );
  }
  const box = [
    styles.card,
    { flexGrow: 1, flexBasis: 310, flexShrink: 1, justifyContent: "center", gap: 10 },
  ] as const;
  if (support)
    return (
      <View style={box}>
        <Text style={ui.muted}>Only the owner can export a report.</Text>
      </View>
    );
  return (
    <View style={box}>
      <Text style={styles.label}>Export full report</Text>
      <View style={styles.row}>
        {request ? (
          <Button
            label={`Retry ${names[request.format]}`}
            disabled={disabled}
            onPress={() => create(request.format)}
          />
        ) : (
          <>
            {start("xlsx")}
            {start("pdf")}
          </>
        )}
      </View>
      {waiting && (
        <Text accessibilityLiveRegion="polite" style={ui.muted}>
          Preparing {names[file.format]}…
        </Text>
      )}
      {query.error && <Notice message="Could not check this export." />}
      {(waiting || query.error) && (
        <Button
          label="Check status"
          secondary
          disabled={disabled || query.isFetching}
          onPress={() => void query.refetch()}
        />
      )}
      {file?.status === "ready" && file.asOf && file.expiresAt && (
        <>
          <Text style={styles.label} accessibilityLiveRegion="polite">
            {names[file.format]} ready · Data as of {localTimestamp(file.asOf)}
          </Text>
          <Button label={`${verb} ${names[file.format]}`} disabled={disabled} onPress={download} />
          <Text style={ui.muted}>Expires {localTimestamp(file.expiresAt)}</Text>
        </>
      )}
      {file?.status === "failed" && (
        <Notice message="Export failed. Try again or choose a shorter period for large reports." />
      )}
      {file?.status === "expired" && <Notice message="Export expired. Create a new file above." />}
      <Notice message={error} />
    </View>
  );
}

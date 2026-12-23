import { formatDate, formatINR } from "@ds/shared";
import type { Period, ReportRow, Summary, Totals } from "@ds/shared/contract";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useFeeReport } from "../../api/hooks/fee-reports";
import { useOnline } from "../../api/hooks/payments";
import { Button, styles } from "../../ui/forms";
import { Choice, More, State, ui } from "../ui";
import { ExportActions, localTimestamp } from "./export";

export function Report({ selection }: { selection: Period }) {
  const [status, setStatus] = useState<ReportRow["status"]>("valid");
  const query = useFeeReport(selection, status);
  const online = useOnline();
  const report = query.data?.pages[0];
  const refresh = (
    <Button
      label="Refresh report"
      secondary
      disabled={!online || query.isFetching}
      onPress={() => void query.refetch()}
    />
  );
  if (!report || query.error)
    return (
      <>
        <State query={query} />
        {refresh}
      </>
    );
  const rows = query.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <>
      <View style={ui.wrap}>
        <Overview report={report} />
        <ExportActions selection={selection} />
      </View>
      <View style={ui.wrap}>
        <View style={sheet.column}>
          <View style={styles.card}>
            <Text style={styles.heading}>By course</Text>
            {!report.courses.length && <Text style={ui.muted}>No collections in this period.</Text>}
            {report.courses.map((course) => (
              <Subtotal key={course.courseId} label={course.courseName} row={course} />
            ))}
          </View>
          <View style={styles.card}>
            <View style={sheet.row}>
              <Text style={styles.heading}>Receipts</Text>
              {refresh}
            </View>
            <View style={styles.row}>
              <Choice
                selected={status === "valid"}
                label={`Valid (${report.receiptCount})`}
                onPress={() => setStatus("valid")}
              />
              <Choice
                selected={status === "void"}
                label={`Voided (${report.voidCount})`}
                onPress={() => setStatus("void")}
              />
            </View>
            {status === "void" && (
              <Text style={ui.muted}>Listed by payment date. Excluded from collections.</Text>
            )}
            {query.isPlaceholderData ? (
              <Text style={ui.muted}>Loading receipts…</Text>
            ) : (
              <>
                {rows.length === 0 && (
                  <Text style={ui.muted}>
                    No {status === "valid" ? "valid" : "voided"} receipts in this period.
                  </Text>
                )}
                {rows.map((row) => (
                  <Receipt key={row.id} row={row} />
                ))}
                <More query={query} label="receipts" />
              </>
            )}
          </View>
        </View>
        <View style={[styles.card, sheet.column]}>
          <Text style={styles.heading}>
            {report.view === "monthly" ? "Daily" : "Monthly"} breakdown
          </Text>
          <View style={sheet.row}>
            <Text style={ui.muted}>{report.view === "monthly" ? "Date" : "Month"}</Text>
            <Text style={ui.muted}>Receipts · Collected</Text>
          </View>
          {report.breakdown.map((row) => (
            <Subtotal
              key={row.bucket}
              row={row}
              label={
                report.view === "monthly" ? formatDate(row.bucket) : formatDate(row.bucket).slice(3)
              }
            />
          ))}
        </View>
      </View>
    </>
  );
}

function Overview({ report }: { report: Summary }) {
  return (
    <View style={sheet.summary}>
      <View style={sheet.row}>
        <Text style={[styles.text, sheet.light]}>Total collected</Text>
        <Text style={[styles.label, sheet.light]}>
          {report.receiptCount} valid {report.receiptCount === 1 ? "receipt" : "receipts"}
        </Text>
      </View>
      <Text style={[styles.title, ui.light, sheet.numeric]}>
        {formatINR(report.collectedPaise)}
      </Text>
      <View style={sheet.split}>
        {(
          [
            ["Cash", report.cashPaise],
            ["UPI", report.upiPaise],
          ] as const
        ).map(([name, amount]) => (
          <View key={name} style={{ gap: 4, flexGrow: 1 }}>
            <Text style={[styles.text, sheet.light]}>{name}</Text>
            <Text style={[styles.heading, ui.light, sheet.numeric]}>{formatINR(amount)}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function Subtotal({ row, label }: { row: Totals; label: string }) {
  return (
    <View style={sheet.entry}>
      <View style={sheet.row}>
        <Text style={[row.receiptCount ? styles.label : ui.muted, { maxWidth: "100%" }]}>
          {label}
        </Text>
        <Text style={[row.receiptCount ? styles.label : ui.muted, sheet.numeric]}>
          {row.receiptCount} · {formatINR(row.collectedPaise)}
        </Text>
      </View>
      {!!row.receiptCount && (
        <Text style={ui.muted}>
          Cash {formatINR(row.cashPaise)} · UPI {formatINR(row.upiPaise)}
        </Text>
      )}
    </View>
  );
}

function Receipt({ row }: { row: ReportRow }) {
  return (
    <View style={sheet.entry}>
      <View style={sheet.row}>
        <Text style={[styles.label, { maxWidth: "100%" }]}>{row.studentName}</Text>
        <Text style={[styles.label, sheet.numeric]}>{formatINR(row.amountPaise)}</Text>
      </View>
      <Text style={styles.text}>
        {row.courseName} · {row.mode === "upi" ? "UPI" : "Cash"}
        {row.status === "valid" ? " · Valid" : null}
      </Text>
      <Text style={ui.muted}>
        {row.receiptNo} · {formatDate(row.paidOn)}
      </Text>
      {row.voidedAt && <Text style={styles.error}>VOID · {localTimestamp(row.voidedAt)}</Text>}
    </View>
  );
}

const sheet = StyleSheet.create({
  summary: {
    backgroundColor: "#12483a",
    borderRadius: 14,
    padding: 20,
    gap: 10,
    flexGrow: 2,
    flexBasis: 450,
    flexShrink: 1,
    justifyContent: "center",
  },
  column: { flexBasis: 410, flexShrink: 1, flexGrow: 1, gap: 14, alignSelf: "flex-start" },
  light: { color: "#d5f3e7" },
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  entry: { borderTopWidth: 1, borderColor: "#d7e3db", paddingTop: 12, gap: 6 },
  split: {
    borderTopWidth: 1,
    borderColor: "#598274",
    paddingTop: 12,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  numeric: { fontVariant: ["tabular-nums"] },
});

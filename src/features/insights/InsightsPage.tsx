import { ChartNoAxesCombined } from "lucide-react";
import { PageHeading } from "../../shared/ui/PageHeading";
import { useEffect, useRef } from "react";
import { init, use } from "echarts/core";
import { BarChart } from "echarts/charts";
import {
  GridComponent,
  TooltipComponent,
  AriaComponent,
} from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
import { stages, formatMoney, type Deal } from "../pipeline";
use([BarChart, GridComponent, TooltipComponent, AriaComponent, SVGRenderer]);
export default function InsightsPage({ deals }: { deals: readonly Deal[] }) {
  const container = useRef<HTMLDivElement>(null);
  const values = stages.map((stage) => ({
    stage,
    value: deals
      .filter((deal) => deal.stage === stage)
      .reduce((total, deal) => total + deal.amount, 0),
  }));
  useEffect(() => {
    if (!container.current) return;
    const chart = init(container.current, undefined, { renderer: "svg" });
    chart.setOption({
      aria: { enabled: true },
      animation: false,
      tooltip: {
        trigger: "axis",
        valueFormatter: (value: number) => formatMoney(value),
      },
      grid: { left: 65, right: 24, top: 24, bottom: 36 },
      xAxis: {
        type: "category",
        data: stages,
        axisTick: { show: false },
        axisLine: { lineStyle: { color: "#dfe3e8" } },
        axisLabel: { color: "#626b78" },
      },
      yAxis: {
        type: "value",
        axisLabel: { formatter: (value: number) => "$" + value / 1000 + "k" },
        splitLine: { lineStyle: { color: "#f0f1f4" } },
      },
      series: [
        {
          type: "bar",
          data: stages.map((stage) =>
            deals
              .filter((deal) => deal.stage === stage)
              .reduce((total, deal) => total + deal.amount, 0),
          ),
          itemStyle: { color: "#4b5563", borderRadius: [4, 4, 0, 0] },
          barMaxWidth: 64,
        },
      ],
    });
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(container.current);
    return () => {
      observer.disconnect();
      chart.dispose();
    };
  }, [deals]);
  return (
    <>
      <PageHeading
        title="Pipeline insights"
        icon={<ChartNoAxesCombined size={18} aria-hidden="true" />}
      />
      <section className="insights-panel">
        <h2>Deal value by stage</h2>
        <p>
          Current snapshot · USD · includes won and lost deals. This is not a
          conversion report.
        </p>
        <div
          ref={container}
          className="chart"
          role="img"
          aria-label="Deal value by stage; exact values in the table below"
        />
        <table>
          <caption>Current deal value · USD</caption>
          <thead>
            <tr>
              <th>Stage</th>
              <th>Deal value</th>
            </tr>
          </thead>
          <tbody>
            {values.map((item) => (
              <tr key={item.stage}>
                <th scope="row">{item.stage}</th>
                <td>{formatMoney(item.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}

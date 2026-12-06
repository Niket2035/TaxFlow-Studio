import { runDownloads } from "./runner";
import { OUTPUT_DIR } from "./paths";

// PowerShell:  $env:PAN="ABCDE1234F"; $env:PASS="..."; npm run cli -w @suite/automation
runDownloads({
  clients: [
    {
      id: "1",
      name: "Test",
      pan: process.env.PAN!,
      password: process.env.PASS!,
    },
  ],
  assessmentYear: process.env.AY ?? "2025-26",
  outputDir: OUTPUT_DIR,
  headless: false,
  onLog: (e) => console.log(`${e.time} [${e.level}] ${e.message}`),
  onStatus: () => {},
});

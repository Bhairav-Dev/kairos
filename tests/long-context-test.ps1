# Needle-in-a-haystack test: a long prompt of filler log lines with one hidden fact, then a question about it.
param([int]$Lines = 1400, [double]$Depth = 0.6, [int]$Port = 8099)
$cities = "Denver","Austin","Boise","Fresno","Tulsa","Omaha","Reno","Tacoma","Mesa","Akron"
$items  = "boxes","crates","pallets","bundles","cartons"
$sb = New-Object System.Text.StringBuilder
$needleAt = [int]($Lines * $Depth)
for ($i = 1; $i -le $Lines; $i++) {
  $c = $cities[$i % $cities.Count]; $it = $items[($i * 7) % $items.Count]
  [void]$sb.AppendLine("Log entry ${i}: the warehouse in $c shipped $(($i * 37) % 900 + 50) $it on schedule, and the driver reported clear roads.")
  if ($i -eq $needleAt) { [void]$sb.AppendLine("Log entry ${i}b: the secret code for the Kairos vault is 7381-ALPHA.") }
}
$question = "Above is a shipping log. One entry mentions a secret code for the Kairos vault. What is the code, and which entry number is it in? Answer in one short sentence."
$prompt = $sb.ToString() + "`n" + $question
$body = @{ model = "qwen4-35b-a3b-gsq-rco-iq2_s"; max_tokens = 600; messages = @(@{ role = "user"; content = $prompt }) } | ConvertTo-Json -Depth 5
$sw = [Diagnostics.Stopwatch]::StartNew()
$r = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/v1/chat/completions" -Method Post -ContentType "application/json; charset=utf-8" -Body ([Text.Encoding]::UTF8.GetBytes($body)) -TimeoutSec 3600
$sw.Stop()
"needle: entry ${needleAt}b, code 7381-ALPHA, at $([int]($Depth*100))% depth of $Lines lines"
"seconds: {0:N1}" -f $sw.Elapsed.TotalSeconds
"usage: " + ($r.usage | ConvertTo-Json -Compress)
"timings: " + ($r.timings | ConvertTo-Json -Compress)
"reply: " + $r.choices[0].message.content

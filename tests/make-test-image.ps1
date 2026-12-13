# Draws a test picture whose content is known exactly, for checking the model's image reading.
Add-Type -AssemblyName System.Drawing
$bmp = New-Object System.Drawing.Bitmap 512, 384
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = "AntiAlias"
$g.Clear([System.Drawing.Color]::White)
$g.FillEllipse([System.Drawing.Brushes]::Red, 40, 60, 160, 160)          # red circle, left
$g.FillRectangle([System.Drawing.Brushes]::Blue, 300, 80, 150, 120)      # blue rectangle, right
$font = New-Object System.Drawing.Font("Arial", 40, [System.Drawing.FontStyle]::Bold)
$g.DrawString("KAIROS 42", $font, [System.Drawing.Brushes]::Black, 110, 270)
$g.Dispose()
$out = Join-Path $PSScriptRoot "vision-test.png"
$bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()
Write-Output "saved $out"

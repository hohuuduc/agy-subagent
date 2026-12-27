$ErrorActionPreference = 'Stop'

# Standalone WinForms monitor that reads JSON line events from stdin.
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()

$form = New-Object Windows.Forms.Form
$form.Text = 'AGY Subagent'
$form.StartPosition = 'CenterScreen'
$form.ClientSize = New-Object Drawing.Size(680, 540)
$form.MinimumSize = New-Object Drawing.Size(480, 420)
$form.BackColor = '#101924'
$form.Padding = 18
$form.Font = New-Object Drawing.Font('Segoe UI', 10)

function New-PanelText($top, $height, $color, $size) {
    $box = New-Object Windows.Forms.RichTextBox
    $box.SetBounds(18, $top, 644, $height)
    $box.Anchor = 'Top,Left,Right'
    $box.BorderStyle = 'None'
    $box.ReadOnly = $true
    $box.DetectUrls = $false
    $box.BackColor = $form.BackColor
    $box.ForeColor = $color
    $box.Font = New-Object Drawing.Font('Segoe UI', $size)
    $form.Controls.Add($box)
    return $box
}

$head = New-PanelText 16 40 '#61E4C4' 15
$task = New-PanelText 62 62 '#F3F7FF' 11
$log = New-PanelText 136 184 '#ABC1DB' 10
$label = New-PanelText 330 24 '#61E4C4' 9
$label.Text = 'KẾT QUẢ TỪ AGY'
$reply = New-PanelText 357 165 '#F3F7FF' 11
$reply.Anchor = 'Top,Bottom,Left,Right'

$inputStream = New-Object IO.StreamReader([Console]::OpenStandardInput(), [Text.Encoding]::UTF8)
$script:read = $inputStream.ReadLineAsync()
$script:state = 'Đang mở'
$clock = [Diagnostics.Stopwatch]::StartNew()

$timer = New-Object Windows.Forms.Timer
$timer.Interval = 100
$timer.Add_Tick({
    for ($i = 0; $i -lt 100 -and $script:read.IsCompleted; $i++) {
        $line = $script:read.Result
        if ($null -eq $line) {
            $timer.Stop()
            if ($clock.IsRunning) {
                $script:state = 'Mất kết nối'
            }
            break
        }

        $script:read = $inputStream.ReadLineAsync()
        $event = ConvertFrom-Json -InputObject $line

        if ($event.kind -eq 'start') {
            $task.Text = $event.body
            $script:state = $event.title
            continue
        }

        if ($event.kind -in 'text', 'replace') {
            if ($event.kind -eq 'replace') {
                $reply.Clear()
            }
            $reply.AppendText($event.body)
            $reply.ScrollToCaret()
            $script:state = 'Đang trả lời'
            continue
        }

        $script:state = 'Đang xử lý'
        if ($event.kind -in 'done', 'error') {
            $clock.Stop()
            $script:state = $event.title
            if ($event.kind -eq 'error') {
                $head.ForeColor = '#FFA18F'
            }
        }

        $log.AppendText("$($event.time)    $($event.title)  $($event.body)`n")
        $log.ScrollToCaret()
    }

    $head.Text = "AGY Subagent    /    $script:state    ·    " + $clock.Elapsed.ToString('mm\:ss')
})

$timer.Start()
[void]$form.ShowDialog()
$timer.Dispose()
$form.Dispose()

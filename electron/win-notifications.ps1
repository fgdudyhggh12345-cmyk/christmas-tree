# Reads local Windows 10/11 notifications via built-in WinRT UserNotificationListener,
# with a built-in .NET UIAutomationClient live toast popup watcher fallback (zero third-party tools).
$ErrorActionPreference = 'Stop'

# WinRT notification permission must be requested on a UI thread.
Add-Type -AssemblyName System.Windows.Forms
$script:messagePump = New-Object System.Windows.Forms.Form
$script:messagePump.ShowInTaskbar = $false
$script:messagePump.Opacity = 0
$script:messagePump.Size = New-Object System.Drawing.Size(1, 1)
$script:messagePump.Show()
$script:messagePump.Hide()

$winrtAllowed = $false
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  [Windows.UI.Notifications.Management.UserNotificationListener, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
  [Windows.UI.Notifications.NotificationKinds, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null

  $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  })[0]

  function Await-WinRT($WinRtTask, $ResultType) {
    $netTask = $asTaskGeneric.MakeGenericMethod($ResultType).Invoke($null, @($WinRtTask))
    $deadline = [DateTime]::UtcNow.AddSeconds(15)
    while (-not $netTask.IsCompleted -and [DateTime]::UtcNow -lt $deadline) {
      [System.Windows.Forms.Application]::DoEvents()
      Start-Sleep -Milliseconds 25
    }
    if (-not $netTask.IsCompleted) { throw 'Windows notification API timed out.' }
    if ($netTask.IsFaulted) { throw $netTask.Exception }
    return $netTask.Result
  }

  $listener = [Windows.UI.Notifications.Management.UserNotificationListener]::Current
  $access = Await-WinRT ($listener.RequestAccessAsync()) ([Windows.UI.Notifications.Management.UserNotificationListenerAccessStatus])
  $accessStr = "$access"
  Write-Output (@{ type = 'status'; access = $accessStr } | ConvertTo-Json -Compress)
  if ($accessStr -eq 'Allowed') {
    $winrtAllowed = $true
  }
} catch {
  Write-Output (@{ type = 'status'; access = 'Denied' } | ConvertTo-Json -Compress)
}

$seen = @{}

# Baseline notifications already present at launch so only newly-arriving items
# create ornaments. If the listener cannot enumerate, switch to live toast capture.
if ($winrtAllowed) {
  try {
    $existingNotifications = Await-WinRT ($listener.GetNotificationsAsync([Windows.UI.Notifications.NotificationKinds]::Toast)) ([System.Collections.Generic.IReadOnlyList[Windows.UI.Notifications.UserNotification]])
    foreach ($existing in $existingNotifications) {
      $seen["win-$($existing.Id)"] = $true
    }
  } catch {
    $winrtAllowed = $false
    Write-Output (@{ type = 'status'; access = 'Denied' } | ConvertTo-Json -Compress)
  }
}

if ($winrtAllowed) {
  while ($true) {
    try {
      $notifs = Await-WinRT ($listener.GetNotificationsAsync([Windows.UI.Notifications.NotificationKinds]::Toast)) ([System.Collections.Generic.IReadOnlyList[Windows.UI.Notifications.UserNotification]])
      foreach ($n in $notifs) {
        $id = "win-$($n.Id)"
        if (-not $seen.ContainsKey($id)) {
          $seen[$id] = $true
          $appName = $n.AppInfo.DisplayInfo.DisplayName
          if (-not $appName) { $appName = 'Windows' }
          $binding = $n.Notification.Visual.GetBinding([Windows.UI.Notifications.KnownNotificationBindings]::ToastGeneric)
          $texts = $binding.GetTextElements()
          $title = if ($texts.Count -ge 1) { $texts[0].Text } else { 'Notification' }
          $bodyLines = @()
          for ($i = 1; $i -lt $texts.Count; $i++) {
            if ($texts[$i].Text) { $bodyLines += $texts[$i].Text }
          }
          $body = ($bodyLines -join "`n").Trim()
          $payload = @{
            type = 'notification'
            id = $id
            appName = $appName
            title = $title
            body = $body
            timestamp = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
          } | ConvertTo-Json -Compress
          Write-Output $payload
        }
      }
    } catch {}
    Start-Sleep -Seconds 2
  }
} else {
  # Fallback for unpackaged .exe when Action Center listener access is Denied:
  # Captures live Windows 10/11 toast banners via built-in .NET UIAutomationClient.
  try {
    Add-Type -AssemblyName UIAutomationClient
    Add-Type -AssemblyName UIAutomationTypes

    $root = [System.Windows.Automation.AutomationElement]::RootElement
    Write-Output (@{ type = 'status'; access = 'ToastFallback' } | ConvertTo-Json -Compress)
    $winCond = New-Object System.Windows.Automation.PropertyCondition(
      [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
      [System.Windows.Automation.ControlType]::Window
    )
    $textCond = New-Object System.Windows.Automation.PropertyCondition(
      [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
      [System.Windows.Automation.ControlType]::Text
    )

    while ($true) {
      try {
        $windows = $root.FindAll([System.Windows.Automation.TreeScope]::Children, $winCond)
        $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        foreach ($win in $windows) {
          $cls = $win.Current.ClassName
          $wName = $win.Current.Name
          $isToastWindow = ($wName -match '(?i)(notification|toast|banner)') -or ($cls -match '(?i)(toast|notification)' -and $wName)
          if (-not $isToastWindow) { continue }

          $textNodes = $win.FindAll([System.Windows.Automation.TreeScope]::Descendants, $textCond)
          $lines = @()
          foreach ($tn in $textNodes) {
            $txt = ($tn.Current.Name).Trim()
            if ($txt -and $txt -notin @('Close', 'Dismiss', 'Settings', 'Notification', 'New notification')) {
              if ($lines.Count -eq 0 -or $lines[$lines.Count - 1] -ne $txt) {
                $lines += $txt
              }
            }
          }
          if ($lines.Count -ge 2) {
            $appName = $lines[0]
            $title = $lines[1]
            $body = if ($lines.Count -ge 3) { ($lines[2..($lines.Count - 1)] -join "`n").Trim() } else { '' }
            $sig = "$appName|$title|$body"
            $lastSeen = $seen[$sig]
            if (-not $lastSeen -or ($nowMs - $lastSeen) -gt 20000) {
              $seen[$sig] = $nowMs
              $payload = @{
                type = 'notification'
                id = "toast-$nowMs-$([Math]::Abs($sig.GetHashCode()))"
                appName = $appName
                title = $title
                body = $body
                timestamp = $nowMs
              } | ConvertTo-Json -Compress
              Write-Output $payload
            }
          }
        }
      } catch {}
      Start-Sleep -Milliseconds 650
    }
  } catch {
    Write-Output (@{ type = 'status'; access = 'ToastFallbackUnavailable' } | ConvertTo-Json -Compress)
    # Keep the process alive so Electron can report the failure and restart if needed.
    while ($true) { Start-Sleep -Seconds 30 }
  }
}

-- Music Drop: clicks the receiver's name in the AirDrop window that MusicDropAirDrop opened.
--
--   osascript click_airdrop.applescript <pid> <name> <seconds>      click it, waiting up to <seconds>
--   osascript click_airdrop.applescript <pid> --dump <seconds>      list what the window shows (for setup)
--
-- Prints "clicked <role>: <label>", "notfound", "noaccess" or "dump" lines.
-- Needs Accessibility permission for the app that runs it (Terminal, iTerm...):
-- System Settings > Privacy & Security > Accessibility.
-- An exact match on the name wins over a partial one, so "Alex" won't hit "Alex's Mac" first
-- when "Alex" itself is there.

on labelOf(e)
	set n to ""
	try
		set v to name of e
		if v is not missing value then set n to v as text
	end try
	if n is "" then
		try
			set v to description of e
			if v is not missing value then set n to v as text
		end try
	end if
	if n is "" then
		try
			set v to title of e
			if v is not missing value then set n to v as text
		end try
	end if
	if n is "" then
		try
			set v to value of e
			if v is not missing value and class of v is text then set n to v
		end try
	end if
	return n
end labelOf

on pressIt(e)
	tell application "System Events"
		set r to ""
		try
			set r to role of e
		end try
		if r is "AXButton" or r is "AXRadioButton" or r is "AXCell" then
			try
				perform action "AXPress" of e
				return r
			end try
		end if
		try
			click e
			return r
		end try
		try
			perform action "AXPress" of e
			return r
		end try
	end tell
	return ""
end pressIt

on run argv
	set targetPid to (item 1 of argv) as integer
	set targetName to item 2 of argv
	set waitSeconds to (item 3 of argv) as integer
	set dumping to (targetName is "--dump")
	set startedAt to current date
	tell application "System Events"
		try
			set uiOn to UI elements enabled
		on error
			return "noaccess"
		end try
		if not uiOn then return "noaccess"
		repeat
			try
				set p to first process whose unix id is targetPid
				try
					set frontmost of p to true
				end try
				set partial to missing value
				repeat with w in (windows of p)
					set els to entire contents of w
					repeat with e in els
						set lbl to my labelOf(e)
						if dumping then
							if lbl is not "" then
								set r to ""
								try
									set r to role of e
								end try
								log "dump " & r & ": " & lbl
							end if
						else if lbl is targetName then
							set r to my pressIt(e)
							if r is not "" then return "clicked " & r & ": " & lbl
						else if partial is missing value and lbl contains targetName then
							set partial to e
						end if
					end repeat
				end repeat
				if dumping and (count of windows of p) > 0 then return "dump done"
				if partial is not missing value then
					set r to my pressIt(partial)
					if r is not "" then return "clicked " & r & ": " & my labelOf(partial)
				end if
			on error errText number errNum
				if errNum is -1719 or errNum is -25211 then return "noaccess"
			end try
			if ((current date) - startedAt) > waitSeconds then return "notfound"
			delay 0.4
		end repeat
	end tell
end run

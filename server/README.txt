AMPARO SERVER

First time
1. Copy this folder to the ZimaBoard, for example to /DATA/AppData/amparo
2. In that folder run:   docker compose up -d
3. Get your setup code:  cat data/setup-code.txt
4. On your phone open http://ZIMABOARD-ADDRESS:8787 , tap "I have a code",
   and enter your name and the setup code. You are now the organizer.
5. More > Invite someone makes a code for each other person.

From the other houses
Do not open port 8787 on your router. Install Tailscale on the ZimaBoard and
on each phone, and use the ZimaBoard's Tailscale address (100.x.x.x:8787) as
the server address on every phone, including yours, so it works everywhere.

Updating
Replace server.mjs and the www folder with the new ones, keep data, then run:
docker compose up -d --force-recreate

Backups
The database is copied to data/backups every day, 14 days kept. That is on the
same disk, so also copy the whole data folder to another drive now and then.
To go back: stop the server, delete data/amparo.db, data/amparo.db-wal and
data/amparo.db-shm, copy a backup to data/amparo.db, start it again. Phones
put back anything newer that they still have.

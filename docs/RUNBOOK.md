# Runbook: the product on a real server

This guide is for you if you have never used AWS. Do the steps in order. After each step there is a **Check**. If the check fails, stop there and look at [If something goes wrong](#9-if-something-goes-wrong).

| I want to… | Chapter |
| --- | --- |
| Set up the test server for the first time | [1](#1-before-you-start), [2](#2-create-the-test-server), [3](#3-the-first-deployment) |
| Put a new version online, or go back to an old one | [4](#4-every-day) |
| Understand an alarm email | [4](#an-alarm-arrives) |
| Save money while nobody tests | [4](#pause-the-server) |
| Practise or do a restore of a backup | [5](#5-backups) |
| Replace passwords and keys | [6](#6-secrets) |
| React to stolen or leaked data | [7](#7-a-data-breach) |
| Remove everything | [8](#8-remove-everything) |

**What runs where.** GitHub keeps the code and builds the programs. AWS in Mumbai runs them on one server, next to a private database and a private file store. Sentry collects reports about errors. WhatsApp and push notifications are only simulated. The test server sends nothing to real people.

**What it costs.** About $35 a month plus 18% tax while it runs all day, and about $10 while it is paused. You get an email before it gets more expensive.

**Two places where you type.**

- **CloudShell** is a terminal inside the AWS website. Open it with the `>_` symbol at the top of the AWS page. All blocks marked with *CloudShell* belong there. It already knows who you are, so you never need an AWS key on your computer.
- **The server's terminal.** In the AWS website, open **EC2 → Instances**, select `driving-school-staging`, press **Connect**, choose **Session Manager** and press **Connect** again. All blocks marked with *Server* belong there.

Never copy a password, a key, your account number or a real phone number into GitHub, a chat or a screenshot. The GitHub repository is public, and so are the logs of its actions.

---

## 1. Before you start

You need about two hours, spread over a day.

**1.1 Prepare the AWS account.**

1. Sign in with your main AWS login (*root user*). Open your name at the top right → **Security credentials** and turn on **multi-factor authentication** with an authenticator app.
2. Open **Billing and Cost Management**. If your account is on the *Free plan*, upgrade it to the *Paid plan*. The Free plan refuses parts that we need, such as seven days of backups. Your free credits stay and are used first.
3. Open **IAM → Users → Create user**. Call it `admin`, allow access to the AWS website and attach the policy `AdministratorAccess`. Don't create an access key. Sign out, sign in as `admin` and turn on multi-factor authentication for it too. Use this user from now on and keep the main login for emergencies.
4. At the top right, choose the region **Asia Pacific (Mumbai) ap-south-1**. Look at it each time you sign in. In another region, all pages look empty.

**Check** (*CloudShell*): this prints `ap-south-1`.

```sh
echo "$AWS_REGION"
```

**1.2 Have a domain.** Any domain that you own works, for example `example.com`. You need to know where you can add DNS records for it. That is usually the company that sold it.

**1.3 Have a Sentry account, now or later.** The product works without it. [Chapter 3](#34-turn-on-error-reports) shows how to add it.

---

## 2. Create the test server

**2.1 Get the template.** It is a text file that lists every part. AWS builds exactly what it says.

*CloudShell*

```sh
curl -fsSLO https://raw.githubusercontent.com/sujalc879/driving-school-kit/main/deploy/aws.yaml
head -n 4 aws.yaml
```

**Check:** you see `Driving School: one complete environment …`.

**2.2 Say who you are.** Replace both values with your own. The email address gets alarms and cost warnings.

*CloudShell*

```sh
DOMAIN=example.com
EMAIL=you@example.com
```

**2.3 Find the newest system for the server.**

*CloudShell*

```sh
IMAGE=$(aws ssm get-parameter --query Parameter.Value --output text \
  --name /aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64)
echo "$IMAGE"
```

**Check:** you see a name that starts with `ami-`.

**2.4 Create everything.** This takes 15 to 20 minutes. If CloudShell goes to sleep meanwhile, AWS keeps working.

*CloudShell*

```sh
aws cloudformation deploy --stack-name driving-school-staging --template-file aws.yaml \
  --capabilities CAPABILITY_IAM \
  --parameter-overrides Domain="$DOMAIN" AlertEmail="$EMAIL" ServerImage="$IMAGE"
```

**Check:** the last line is `Successfully created/updated stack - driving-school-staging`.

**2.5 Confirm the alarm email.** AWS sends you a mail with the subject *AWS Notification - Subscription Confirmation*. Open it and press **Confirm subscription**.

**Check:** a few minutes later you get a mail about `SilenceAlarm`. It says that the worker gives no sign of life. That is right, because nothing runs yet. It also proves that alarms reach you.

**2.6 Teach CloudShell a shortcut.** `show` prints a value of your server. You need it often.

*CloudShell*

```sh
cat >> ~/.bashrc <<'END'
show() { aws cloudformation describe-stacks --stack-name driving-school-staging \
  --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
END
. ~/.bashrc
show App
show Api
show ServerAddress
```

**Check:** you see `app-staging.` and `api-staging.` with your domain, and an address with four numbers.

**2.7 Point your domain to the server.** On the website of your domain, add two records of type **A**. Both get the address from `show ServerAddress`.

| Type | Name | Value |
| --- | --- | --- |
| A | `app-staging` | the address |
| A | `api-staging` | the address |

If your provider offers a *proxy* for the record (Cloudflare shows an orange cloud), turn it off.

**Check** (*CloudShell*): both lines show the address. A new record can take from a few minutes to an hour.

```sh
getent hosts "$(show App)" "$(show Api)"
```

**2.8 Allow GitHub to deploy.** GitHub gets no key. It proves who it is, and AWS then gives it rights for one hour.

1. *CloudShell:* print the name of the role and copy it.

   ```sh
   show GitHubRoleArn
   ```

2. On GitHub, open the repository → **Settings → Environments → New environment**. Call it exactly `staging`.
3. Under **Deployment branches and tags**, choose **Selected branches and tags**, press **Add deployment branch or tag rule** and enter `main`.
4. Under **Environment secrets**, press **Add environment secret**. The name is `AWS_ROLE_ARN`. The value is what you copied.

**Check:** the environment shows one rule (`main`) and one secret (`AWS_ROLE_ARN`).

**2.9 Protect the branch `main`.** Whoever can change `main` can change the server. On GitHub, open **Settings → Rules → Rulesets → New branch ruleset**. Set it to **Active**, choose the **default branch** as target and tick:

- **Restrict deletions** and **Block force pushes**
- **Require a pull request before merging**
- **Require status checks to pass**, with `verify` and `production`

**Check:** the list of rulesets shows it as *Active*.

---

## 3. The first deployment

**3.1 Press the button.** On GitHub, open **Actions → Deploy → Run workflow**. Keep the branch `main`, leave the version empty and press **Run workflow**. The first time takes about 15 minutes.

**Check:** the run is green. The step *Start this version on the server* shows five lines and then `Version … is running`. About ten minutes later, a mail says that `SilenceAlarm` is OK again.

**3.2 Open it.** Go to the address from `show App` in your browser.

**Check:** you see **Sign in**, and the browser shows a closed lock.

**3.3 Create your admin account.** Use your own email address.

*Server*

```sh
sudo driving-school admin you@example.com
```

It prints a password that works once. Sign in with it, scan or type the setup key into your authenticator app, and choose your own password.

**Check:** you see **Schools**. Create a school with an owner, sign in as the owner on your computer and in the browser of your phone, and add a test student with an invented number.

### 3.4 Turn on error reports

1. In Sentry, create two projects: `driving-school-server` (platform *Node.js*) and `driving-school-app` (platform *React Native*). Sentry shows a *DSN* for each, an address that starts with `https://`. In **Settings → Security & Privacy**, turn on **Prevent Storing of IP Addresses**.
2. *CloudShell:* save both addresses. All other values stay as they are.

   ```sh
   aws cloudformation deploy --stack-name driving-school-staging --template-file aws.yaml \
     --capabilities CAPABILITY_IAM --parameter-overrides \
     SentryServer='https://PASTE-THE-SERVER-DSN' SentryApp='https://PASTE-THE-APP-DSN'
   ```

3. Press **Deploy** once more, as in step 3.1. The web app contains its address, so it has to be built again.
4. *Server:* let the API and the worker each send one test error.

   ```sh
   sudo driving-school test-report
   ```

5. Open the web app on your computer and press **F12**. Choose **Console**, type this line and press Enter. The browser may ask you to type `allow pasting` first.

   ```js
   dispatchEvent(new Event("test-report"));
   ```

**Check:** within a minute, Sentry shows two reports in `driving-school-server` (one from *api*, one from *worker*) and one in `driving-school-app`. None of them contains a name, a phone number or your internet address. You also get a mail about `ErrorAlarm`, because our own log now has these errors too. In Sentry, add an alert that sends you an email for new issues.

---

## 4. Every day

### Put a new version online

Merge your change into `main`, wait until the action **CI** is green, and press the button as in step 3.1. If a check fails, the server keeps the old version. If the new version doesn't start, the server goes back by itself and the run turns red.

Visitors may see a break of a few seconds.

### Go back to an earlier version

1. On GitHub, open **Actions → Deploy** and click a green run of the version that you want.
2. Its title is `Deploy` and a version, such as `12-` followed by 40 letters and numbers. Copy the version.
3. Press **Run workflow**, paste the version and start it. This takes about three minutes. AWS keeps the last ten versions.

**Check** (*Server*): this shows the version that you wanted, and four programs that are *healthy*.

```sh
sudo driving-school status
```

Going back changes the programs, not the data. If the newer version had changed the database, the older one must still work with that. Every migration is written that way. To get old *data* back, see [Backups](#5-backups).

### Change a setting

Name only what changes. Then press **Deploy**, or type `sudo driving-school restart` on the server. `SentryApp` and `SupportContact` are part of the web app and always need **Deploy**.

*CloudShell*

```sh
aws cloudformation deploy --stack-name driving-school-staging --template-file aws.yaml \
  --capabilities CAPABILITY_IAM \
  --parameter-overrides MonthlyBudget=80
```

| Name | Meaning | Careful |
| --- | --- | --- |
| `AlertEmail` | who gets alarms | confirm the new mail as in step 2.5 |
| `MonthlyBudget` | dollars a month; a mail comes at 80% | |
| `SupportContact` | shown to a school whose plan has ended | everybody can read it |
| `SentryServer`, `SentryApp` | where error reports go | |
| `ServerType` | for example `t3a.medium` with 4 GB | the server restarts, about 3 minutes |
| `DatabaseType` | for example `db.t4g.small` | the database restarts, about 10 minutes |
| `DatabaseSize` | gigabytes | can only grow |
| `ServerImage` | another value builds a new server | press **Deploy** afterwards |

If a change in `main` touches `deploy/aws.yaml`, get the new file as in step 2.1 and run the command without its last option. All your values stay.

### An admin lost a phone or a password

*Server*

```sh
sudo driving-school admin you@example.com
```

This ends every sign-in of that admin, prints a new password that works once, and asks for a new authenticator.

### Find out what happened

Every answer of the API has a number (`X-Request-Id`), and every error report names it. Our logs never contain names, phone numbers or passwords.

*CloudShell:* the errors of the last day.

```sh
aws logs tail "$(show Logs)" --since 1d --filter-pattern '{ $.level = "error" }'
```

*Server:* the last lines of one program. The names are `api`, `worker`, `web` and `redis`.

```sh
sudo driving-school logs api
```

### An alarm arrives

| The mail names | What it means | What to do |
| --- | --- | --- |
| `SilenceAlarm` | The worker has been silent for ten minutes. Normal while the server is paused. | *Server:* `sudo driving-school status`, then `sudo driving-school restart`. If you can't connect, restart the server in **EC2 → Instances → Instance state → Reboot**. |
| `ErrorAlarm` | The API or the worker met an unexpected error. | Open Sentry, or look at the errors as shown above. One error alone is rarely urgent. |
| `DatabaseFullAlarm` | The database has less than 2 GB left. | Change `DatabaseSize`, for example to `40`. |
| *AWS Budgets* | The month gets more expensive than planned. | Open **Billing → Cost Explorer** and group by *Service*. Pause the server if you don't need it. |

After any alarm, prove that everything works again. *Server:*

```sh
sudo driving-school check
```

**Check:** six lines, each starting with `ok`.

### Pause the server

This saves about two thirds of the cost. The addresses and all data stay.

*CloudShell*

```sh
aws ec2 stop-instances --instance-ids "$(show Server)"
aws rds stop-db-instance --db-instance-identifier "$(show Database)"
```

AWS starts a paused database again by itself after seven days. Pause it again if you need to.

To continue, start the database first. The second line waits for it, usually five to ten minutes.

*CloudShell*

```sh
aws rds start-db-instance --db-instance-identifier "$(show Database)"
aws rds wait db-instance-available --db-instance-identifier "$(show Database)"
aws ec2 start-instances --instance-ids "$(show Server)"
```

**Check** (*CloudShell*): two minutes later, this prints `{"status":"ok"}`.

```sh
curl "https://$(show Api)/health"
```

### Updates

The server installs security updates every Sunday at 03:30 and restarts if it has to. The database does the same shortly before 03:30. You don't have to do anything. Once in three months, do the [exercise](#practise-a-restore) with a backup, and look through **IAM → Users** and the list of people with access on GitHub. Remove everybody who no longer needs it.

---

## 5. Backups

AWS makes a backup of the database every night at 02:00 and keeps seven days. In between it records every change, so you can go back to any minute of these days. Files are never overwritten, and the programs can't delete receipts.

### Practise a restore

Do this now, and then every three months. A backup that nobody has tried is only a hope. It takes about 30 minutes, costs a few cents and doesn't touch the real database.

1. *CloudShell:* find last night's backup.

   ```sh
   BACKUP=$(aws rds describe-db-snapshots --db-instance-identifier "$(show Database)" \
     --query 'sort_by(DBSnapshots,&SnapshotCreateTime)[-1].DBSnapshotIdentifier' --output text)
   echo "$BACKUP"
   ```

   **Check:** the name contains last night's date.

2. *CloudShell:* make a second, separate database from it. The last line prints its address.

   ```sh
   aws rds restore-db-instance-from-db-snapshot --db-instance-identifier restore-test \
     --db-snapshot-identifier "$BACKUP" --db-instance-class db.t4g.micro \
     --db-subnet-group-name "$(show DatabaseSubnets)" \
     --vpc-security-group-ids "$(show DatabaseFirewall)" \
     --no-publicly-accessible --no-multi-az > /dev/null
   aws rds wait db-instance-available --db-instance-identifier restore-test
   aws rds describe-db-instances --db-instance-identifier restore-test \
     --query 'DBInstances[0].Endpoint.Address' --output text
   ```

3. *Server:* compare both. Paste the address behind the second command.

   ```sh
   sudo driving-school count
   ```

   ```sh
   sudo driving-school count PASTE-THE-ADDRESS
   ```

   **Check:** the numbers of schools, students and payments are the same, or a little smaller in the backup. The last payment in the backup is from before last night.

4. *CloudShell:* delete the second database.

   ```sh
   aws rds delete-db-instance --db-instance-identifier restore-test \
     --skip-final-snapshot --delete-automated-backups > /dev/null
   aws rds wait db-instance-deleted --db-instance-identifier restore-test
   aws rds describe-db-instances --query 'DBInstances[].DBInstanceIdentifier' --output text
   ```

   **Check:** only the real database is left.

Write down the date and how long it took.

### Go back for real

Only do this if data was destroyed. Everything that was entered after the chosen minute is lost.

1. *Server:* stop the product, so that nobody enters anything new.

   ```sh
   sudo driving-school stop
   ```

2. *CloudShell:* choose the last good minute. `+05:30` means Indian time. Then make a new database from that moment.

   ```sh
   WHEN=2027-01-05T10:30:00+05:30
   aws rds restore-db-instance-to-point-in-time --restore-time "$WHEN" \
     --source-db-instance-identifier "$(show Database)" --target-db-instance-identifier restored \
     --db-instance-class db.t4g.micro --db-subnet-group-name "$(show DatabaseSubnets)" \
     --vpc-security-group-ids "$(show DatabaseFirewall)" \
     --no-publicly-accessible --no-multi-az > /dev/null
   aws rds wait db-instance-available --db-instance-identifier restored
   aws rds describe-db-instances --db-instance-identifier restored \
     --query 'DBInstances[0].Endpoint.Address' --output text
   ```

3. *Server:* look at the numbers of the new database, as in step 3 of the exercise. If they are wrong, delete `restored` and choose another minute. If you renewed a database password after that minute, the comparison can't sign in. Then go on without it. Step 5 sets the right passwords.

4. *CloudShell:* make a backup of the good database and give its name to the template. AWS then replaces the real database with it. The old one also stays as a backup. This takes about 30 minutes.

   ```sh
   aws rds create-db-snapshot --db-instance-identifier restored \
     --db-snapshot-identifier good-state > /dev/null
   aws rds wait db-snapshot-available --db-snapshot-identifier good-state
   aws cloudformation deploy --stack-name driving-school-staging --template-file aws.yaml \
     --capabilities CAPABILITY_IAM --parameter-overrides DatabaseSnapshot=good-state
   ```

5. *Server:* start again. This also sets the passwords of the new database.

   ```sh
   sudo driving-school restart
   ```

   **Check:** `Version … is running`. Then `sudo driving-school count` shows the numbers from step 3.

6. *CloudShell:* delete the helper database.

   ```sh
   aws rds delete-db-instance --db-instance-identifier restored \
     --skip-final-snapshot --delete-automated-backups > /dev/null
   ```

Keep the backup `good-state`, and leave `DatabaseSnapshot` as it is from now on. For another restore, use another name.

---

## 6. Secrets

The server creates all passwords and keys by itself and keeps them in AWS Secrets Manager. Nobody has to see or type one. To replace some of them, name them:

*Server*

```sh
sudo driving-school renew JWT_ACCESS_SECRET REFRESH_TOKEN_PEPPER
```

**Check:** `Version … is running`.

| Name | Protects | What people notice |
| --- | --- | --- |
| `JWT_ACCESS_SECRET` | sign-ins for 15 minutes | nothing; the app gets a new one by itself |
| `REFRESH_TOKEN_PEPPER` | sign-ins for 30 days | everybody signs in again |
| `DATABASE_USER_PASSWORD`, `DATABASE_ADMIN_PASSWORD`, `DATABASE_OWNER_PASSWORD` | the database | a short break |
| `DATA_ENCRYPTION_KEY` | authenticators of the admins, later the WhatsApp connections of schools | see below |

**When?** At once after a suspicion, and when somebody with access to AWS leaves. There is no need for a fixed schedule.

**The encryption key** is special. What was locked with the old key can't be opened with the new one. So first give every admin a fresh start, and only then replace the key:

1. *Server:* `sudo driving-school admin <email>` for **every** admin. Write down the passwords, but don't sign in yet.
2. *Server:* `sudo driving-school renew DATA_ENCRYPTION_KEY`.
3. Every admin signs in with the new password and pairs an authenticator again.

If the server answers *Nothing was changed*, an admin is still missing from step 1. If it names schools, those schools have to connect WhatsApp again. No school is connected today. Before the first real school connects, a developer adds a tool that carries the data over to a new key.

**Other secrets**

- *The first user of the database.* AWS changes this password by itself.
- *GitHub's access to AWS.* There is no stored key. To cut it, delete the secret `AWS_ROLE_ARN` in the GitHub environment.
- *Sentry.* A DSN is not a secret. To stop unwanted reports, create a new one in Sentry and [change the setting](#change-a-setting).

---

## 7. A data breach

A breach means that somebody saw, changed, took or destroyed personal data without permission. A suspicion is enough to start. A lost laptop with a signed-in AWS account counts too.

**First, write down the time.** The deadlines below run from the moment when you noticed.

### Stop it

Choose what fits. When in doubt, stop everything.

1. *Server:* stop the product. Nobody can sign in any more, and all data stays.

   ```sh
   sudo driving-school stop
   ```

2. In AWS, open **IAM → Users**. Remove users and access keys that you don't know. Change your own password.
3. On GitHub, delete the secret `AWS_ROLE_ARN` in the environment `staging`, and remove people that you don't know from **Settings → Collaborators**.
4. *Server:* replace the secrets, as in [chapter 6](#6-secrets). Start with these. This also starts the product again, so do it only when the way in is closed.

   ```sh
   sudo driving-school renew JWT_ACCESS_SECRET REFRESH_TOKEN_PEPPER DATABASE_USER_PASSWORD \
     DATABASE_ADMIN_PASSWORD DATABASE_OWNER_PASSWORD
   ```

### Keep the evidence

Don't delete anything, and don't create a new server yet.

*CloudShell:* save the state of the database and of the server's disk.

```sh
aws rds create-db-snapshot --db-instance-identifier "$(show Database)" \
  --db-snapshot-identifier "evidence-$(date +%Y%m%d-%H%M)" > /dev/null
aws ec2 create-snapshots --description "evidence $(date +%Y-%m-%d)" \
  --instance-specification InstanceId="$(show Server)" > /dev/null
```

**Check:** both appear in **RDS → Snapshots** and **EC2 → Snapshots**.

### Find out what happened

- *What did somebody do in the product?* Sign in as admin and open **Audit log**. It shows who changed what.
- *Who called which address, and when?* The log keeps school, user, record and internet address of every request for 400 days.

  *CloudShell:* everything that one internet address did in the last week.

  ```sh
  aws logs tail "$(show Logs)" --since 7d --filter-pattern '{ $.ip = "203.0.113.7" }'
  ```

- *Who did something in AWS?* Open **CloudTrail → Event history**. It goes back 90 days.

Answer these questions in writing: What happened and when? Which schools and how many people? Which data? Is it over?

### Tell the right people

Call your lawyer first. This table is a reminder, not legal advice.

| Who | When | Who tells them |
| --- | --- | --- |
| **CERT-In**, India's agency for computer incidents | within **6 hours** after noticing | you; the form and address are on cert-in.org.in |
| **The schools concerned** | at once, on the same day | you; a school is responsible for its students' data, and we only process it for the school |
| **The people concerned** (students, guardians, trainers) | without delay | the school, with your help |
| **Data Protection Board of India** | first report without delay, details within **72 hours** | the school, with your help; this duty starts around 13 May 2027 |

A first message to a school:

> We noticed on *[date, time]* that *[what happened]*. It concerns *[which data]* of about *[number]* people at your school. We stopped it at *[time]* by *[how]*. What we don't know yet: *[…]*. Your next step: *[…]*. You reach me at any time at *[number]*. The next message comes at *[time]*.

Say only what you know. Don't guess, and don't promise what you can't keep.

### Afterwards

Within two weeks, write down what happened, why it was possible and what changes. Put each change into a pull request.

---

## 8. Remove everything

This ends the test server for good.

1. *CloudShell:* write down the names of the parts that AWS keeps on purpose.

   ```sh
   FILES=$(show Files) SECRETS=$(show Secrets) LOGS=$(show Logs)
   echo "$FILES $SECRETS $LOGS"
   ```

   **Check:** you see three names.

2. *CloudShell:* delete the environment. This takes about 15 minutes.

   ```sh
   aws cloudformation delete-stack --stack-name driving-school-staging
   aws cloudformation wait stack-delete-complete --stack-name driving-school-staging
   ```

   **Check:** no message means success. **EC2 → Instances** shows the server as *Terminated*, and **RDS → Databases** is empty.

3. Files, secrets, logs and a last backup of the database are still there. Continue only if you are sure that nobody needs them.
   - **S3:** open the bucket whose name you wrote down, press **Empty**, follow the instructions and then press **Delete**.
   - *CloudShell:* secrets, logs and backups.

   ```sh
   aws secretsmanager delete-secret --secret-id "$SECRETS" --recovery-window-in-days 7 > /dev/null
   aws logs delete-log-group --log-group-name "$LOGS"
   for BACKUP in $(aws rds describe-db-snapshots --snapshot-type manual \
     --query "DBSnapshots[?starts_with(DBInstanceIdentifier,'driving-school-staging')
       || DBInstanceIdentifier=='restored'].DBSnapshotIdentifier" --output text); do
     aws rds delete-db-snapshot --db-snapshot-identifier "$BACKUP" > /dev/null && echo "deleted $BACKUP"
   done
   ```

4. Delete both DNS records, the GitHub environment `staging` and the two Sentry projects. If you ever saved evidence ([chapter 7](#keep-the-evidence)), also look into **EC2 → Snapshots**.

**Check:** two days later, **Billing → Bills** shows no new cost for EC2, RDS or ECR.

---

## 9. If something goes wrong

**Creating the environment failed.** Ask AWS for the reason:

*CloudShell*

```sh
aws cloudformation describe-stack-events --stack-name driving-school-staging --output text \
  --query "StackEvents[?ResourceStatus=='CREATE_FAILED'].[LogicalResourceId,ResourceStatusReason]"
```

| The reason mentions | Do this |
| --- | --- |
| *free tier*, *free plan* or *not eligible* | Upgrade the account to the Paid plan (step 1.1). |
| *instance type* is not supported in this zone | Add `ServerType=t3.small` to the command in step 2.4. |
| *GitHub* and *already exists* | Your account knows GitHub already. Add `GitHubSignIn=exists`. |
| *Failed to receive … resource signal* | The server couldn't finish its preparation. Try once more. If it fails again, open **EC2 → Instances → Actions → Monitor and troubleshoot → Get system log** before AWS removes the server. |

Then delete the failed attempt with the two lines of [chapter 8, step 2](#8-remove-everything) and repeat step 2.4.

**The Deploy button turns red.** Open the red step and read its last line.

| The message | Do this |
| --- | --- |
| *The tests of this commit have not passed* | Wait until the action **CI** is green. |
| *Not authorized to perform sts:AssumeRoleWithWebIdentity* | The environment on GitHub must be called `staging`, and the secret must match `show GitHubRoleArn`. If you renamed the repository or your GitHub account, a developer has to change `GitHubRepository` in the template. |
| *AWS does not reach the server* | The server is paused or still starting. |
| *A check failed. Nothing was replaced* | The old version still runs. *Server:* `sudo driving-school details` names the failed check: database, encryption, redis, storage, documents or keys. |
| *It does not start. Going back to …* | The old version runs again. The reason is in `sudo driving-school details`. |
| *It can't be opened from outside* | Look at both DNS records (step 2.7). A new certificate can take a few minutes. `sudo driving-school logs web` shows what is missing. |

**The server can't be reached and doesn't recover.** Build a new one. The data is not on the server, so nothing is lost. Repeat step 2.3, then:

*CloudShell*

```sh
aws cloudformation deploy --stack-name driving-school-staging --template-file aws.yaml \
  --capabilities CAPABILITY_IAM --parameter-overrides ServerImage="$IMAGE"
```

Then press **Deploy**. AWS publishes a new image about every two weeks. If `$IMAGE` is still the same as before, nothing changes. In that case open **EC2 → Instances → Instance state**, choose **Stop**, wait until it has stopped, and choose **Start**. This moves the server to another machine.

**You are signed out after every reload.** The web app and the API must live under the same domain, as in step 2.7.

---

## 10. Rehearse at home

You can try everything on your own computer without AWS. It needs Docker, runs the same programs and the same server script, and costs nothing.

```sh
pnpm rehearsal up                       # build, prepare, check and start
pnpm rehearsal admin you@example.test   # the first admin
pnpm rehearsal broken                   # a version that can't start: the old one stays
pnpm e2e                                # a browser plays a school's first day
pnpm rehearsal down                     # remove everything
```

The web app is then at `https://app.ds.localhost`. All commands of the server work here too, for example `pnpm rehearsal status` or `pnpm rehearsal renew JWT_ACCESS_SECRET`.

**A second environment** (production, milestone M10) comes from the same template: another stack name, `Environment=production` and `GitHubSignIn=exists`. It gets its own server, database, files and secrets.

package in.rnsfgc.attend;
import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import android.widget.*;
import android.graphics.Color;
import android.view.Gravity;
import androidx.browser.customtabs.CustomTabsIntent;

public final class MainActivity extends Activity {
  private static final String PORTAL = "https://rnsfgc-attend-26.glassygoose4096.chatgpt.site/";
  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    LinearLayout panel = new LinearLayout(this);
    panel.setOrientation(LinearLayout.VERTICAL);
    panel.setGravity(Gravity.CENTER);
    panel.setBackgroundColor(Color.rgb(237,248,246));
    panel.setPadding(52,100,52,100);
    TextView heading = new TextView(this);
    heading.setText("RNS Attend");
    heading.setTextSize(34);
    heading.setTextColor(Color.rgb(7,88,82));
    panel.addView(heading);
    TextView subtitle = new TextView(this);
    subtitle.setText("RNS First Grade College");
    subtitle.setPadding(0,12,0,60);
    panel.addView(subtitle);
    link(panel,"Attendance",PORTAL);
    link(panel,"Discipline staff portal","https://rnsfgc-discipline.pages.dev/");
    setContentView(panel);
  }
  private void link(LinearLayout panel,String title,String url) {
    Button button = new Button(this);
    button.setText(title);
    button.setOnClickListener(v->new CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(this,Uri.parse(url)));
    panel.addView(button,LinearLayout.LayoutParams.MATCH_PARENT,LinearLayout.LayoutParams.WRAP_CONTENT);
  }
}

using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;

partial class Player {
    bool compact;
    int unfoldedHeight;
    Rectangle fullBounds;
    FormWindowState fullState;
    readonly Size fullMinimum = new Size(350,610);

    void AddPlayerChrome() {
        FormBorderStyle=FormBorderStyle.None;
        Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
    }

    bool HandleChrome(string message) {
        int height;
        if(message.StartsWith("folded:height:",StringComparison.Ordinal)&&
            int.TryParse(message.Substring(14),out height)){
            if(!compact&&WindowState==FormWindowState.Normal)SetFoldedHeight(height);
            return true;
        }
        switch(message) {
            case "window:minimize":
                WindowState=FormWindowState.Minimized;
                return true;
            case "window:maximize":
                if(compact)ToggleCompact();
                WindowState=WindowState==FormWindowState.Maximized?FormWindowState.Normal:FormWindowState.Maximized;
                return true;
            case "window:close":
                Close();
                return true;
            case "window:drag":
                ReleaseCapture();
                SendMessage(Handle,0xA1,(IntPtr)2,IntPtr.Zero);
                return true;
            default:
                return false;
        }
    }

    void SetFoldedHeight(int height){
        if(height==0){
            if(unfoldedHeight==0)return;
            int restore=unfoldedHeight;
            unfoldedHeight=0;
            MinimumSize=fullMinimum;
            ClientSize=new Size(ClientSize.Width,restore);
            return;
        }
        if(height<200||height>1600)return;
        if(unfoldedHeight==0)unfoldedHeight=ClientSize.Height;
        MinimumSize=new Size(fullMinimum.Width,Math.Min(height,250));
        int target=Math.Min(Screen.FromControl(this).WorkingArea.Height,height);
        if(ClientSize.Height!=target)ClientSize=new Size(ClientSize.Width,target);
    }

    void ToggleCompact() {
        if(ui.CoreWebView2==null)return;
        if(!compact){
            fullState=WindowState;
            fullBounds=WindowState==FormWindowState.Maximized?RestoreBounds:Bounds;
            WindowState=FormWindowState.Normal;
            MinimumSize=new Size(fullMinimum.Width,250);
            compact=true;
        }else{
            compact=false;
            MinimumSize=unfoldedHeight>0?new Size(fullMinimum.Width,250):fullMinimum;
            Bounds=fullBounds;
            WindowState=fullState;
        }
        ui.CoreWebView2.PostWebMessageAsJson(json.Serialize(new {compact}));
    }

    protected override void WndProc(ref Message message) {
        base.WndProc(ref message);
        if(message.Msg!=0x84||message.Result!=(IntPtr)1||WindowState!=FormWindowState.Normal)return;
        int value=unchecked((int)message.LParam.ToInt64());
        var point=PointToClient(new Point((short)value,(short)(value>>16)));
        const int grip=5;
        bool left=point.X<grip,right=point.X>=ClientSize.Width-grip;
        bool top=!compact&&point.Y<grip,bottom=!compact&&point.Y>=ClientSize.Height-grip;
        if(top)message.Result=(IntPtr)(left?13:right?14:12);
        else if(bottom)message.Result=(IntPtr)(left?16:right?17:15);
        else if(left||right)message.Result=(IntPtr)(left?10:11);
    }

    [DllImport("user32.dll")]
    static extern bool ReleaseCapture();
    [DllImport("user32.dll")]
    static extern IntPtr SendMessage(IntPtr window,int message,IntPtr wParam,IntPtr lParam);
}
